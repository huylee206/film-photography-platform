import { Request, Response, Router } from "express";
import { z } from "zod";
import { authenticateViaIdentityService } from "../middlewares/soa-auth.middleware";
import { AppError } from "../services/catalog.service";
import { PaymentService } from "../services/payment.service";
import { AuthenticatedRequest } from "../types/catalog.types";

const createPaymentSchema = z.object({
  bookingId: z.string().uuid("bookingId phải đúng định dạng UUID"),
});

const simulateSandboxSchema = z.object({
  transactionRef: z.string().min(4, "Thiếu mã giao dịch transactionRef"),
  responseCode: z.string().max(4).optional(),
});

const uuidSchema = z.string().uuid("ID phải đúng định dạng UUID");

function normalizeQueryParams(query: Request["query"]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(query)) {
    if (typeof value === "string") {
      result[key] = value;
    } else if (Array.isArray(value) && typeof value[0] === "string") {
      result[key] = value[0];
    }
  }
  return result;
}

function handlePaymentError(res: Response, err: unknown): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ message: err.message });
    return;
  }
  console.error("[catalog-booking-service/payments] Error:", err);
  res.status(500).json({ message: "Lỗi xử lý thanh toán VNPay" });
}

export function createPaymentRouter(paymentService: PaymentService): Router {
  const router = Router();

  // 1. Tạo URL thanh toán VNPay Sandbox (yêu cầu JWT qua identity-service)
  router.post(
    "/vnpay-create",
    authenticateViaIdentityService,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = createPaymentSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          message: "Dữ liệu tạo thanh toán không hợp lệ",
          errors: parsed.error.flatten().fieldErrors,
        });
        return;
      }

      const forwardedFor = req.headers["x-forwarded-for"];
      const ipAddr =
        typeof forwardedFor === "string"
          ? forwardedFor.split(",")[0].trim()
          : req.socket.remoteAddress || "127.0.0.1";

      try {
        const result = await paymentService.createPaymentUrl(
          req.user!,
          parsed.data.bookingId,
          ipAddr
        );
        res.status(201).json({ data: result });
      } catch (err) {
        handlePaymentError(res, err);
      }
    }
  );

  // 2. Callback khi trình duyệt quay về từ VNPay Sandbox
  router.get("/vnpay-return", async (req: Request, res: Response) => {
    try {
      const result = await paymentService.processCallback(normalizeQueryParams(req.query));
      res.json({
        message:
          result.payment.status === "SUCCEEDED"
            ? "Thanh toán VNPay thành công, đơn đã chuyển sang CONFIRMED"
            : "Thanh toán VNPay không thành công",
        data: result,
      });
    } catch (err) {
      handlePaymentError(res, err);
    }
  });

  // 3. Webhook IPN từ máy chủ VNPay (chuẩn định dạng RspCode của VNPay)
  router.get("/vnpay-ipn", async (req: Request, res: Response) => {
    try {
      const result = await paymentService.processCallback(normalizeQueryParams(req.query));
      res.json({
        RspCode: result.alreadyProcessed ? "02" : "00",
        Message: result.alreadyProcessed ? "Order already confirmed" : "Confirm Success",
        data: result,
      });
    } catch (err) {
      if (err instanceof AppError) {
        const rspCode = err.statusCode === 404 ? "01" : "97";
        res.status(err.statusCode).json({ RspCode: rspCode, Message: err.message });
        return;
      }
      res.status(500).json({ RspCode: "99", Message: "Unknown error" });
    }
  });

  // 4. Tra cứu lịch sử thanh toán của 1 đơn đặt chỗ
  router.get(
    "/booking/:bookingId",
    authenticateViaIdentityService,
    async (req: AuthenticatedRequest, res: Response) => {
      const idCheck = uuidSchema.safeParse(req.params.bookingId);
      if (!idCheck.success) {
        res.status(400).json({ message: "Booking ID không đúng định dạng UUID" });
        return;
      }
      try {
        const data = await paymentService.listByBooking(req.user!, idCheck.data);
        res.json({ data, total: data.length });
      } catch (err) {
        handlePaymentError(res, err);
      }
    }
  );

  // 5. Giả lập callback VNPay Sandbox có ký HMAC-SHA512 thật (phục vụ demo trên Web)
  router.post(
    "/vnpay-sandbox-simulate",
    authenticateViaIdentityService,
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = simulateSandboxSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          message: "Dữ liệu giả lập VNPay không hợp lệ",
          errors: parsed.error.flatten().fieldErrors,
        });
        return;
      }
      try {
        const result = await paymentService.simulateSandboxCallback(
          req.user!,
          parsed.data.transactionRef,
          parsed.data.responseCode || "00"
        );
        res.json({
          message:
            result.payment.status === "SUCCEEDED"
              ? "VNPay Sandbox xác nhận thành công! Đơn đã CONFIRMED và tự động cấp mã QR"
              : "VNPay Sandbox ghi nhận giao dịch thất bại",
          data: result,
        });
      } catch (err) {
        handlePaymentError(res, err);
      }
    }
  );

  return router;
}