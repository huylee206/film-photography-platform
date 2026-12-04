import { Response, Router } from "express";
import { z } from "zod";
import {
  authenticateViaIdentityService,
  authorizeRoles,
} from "../middlewares/soa-auth.middleware";
import { AppError } from "../services/catalog.service";
import { SessionService } from "../services/session.service";
import { AuthenticatedRequest } from "../types/catalog.types";

const uuidSchema = z.string().uuid("ID phải đúng định dạng UUID");

const checkInSchema = z
  .object({
    qrToken: z.string().min(6, "qrToken không hợp lệ").optional(),
    bookingId: z.string().uuid("bookingId phải là UUID hợp lệ").optional(),
  })
  .refine((data) => Boolean(data.qrToken || data.bookingId), {
    message: "Cần cung cấp qrToken hoặc bookingId để Check-in",
  });

const checkOutSchema = z
  .object({
    qrToken: z.string().min(6, "qrToken không hợp lệ").optional(),
    bookingId: z.string().uuid("bookingId phải là UUID hợp lệ").optional(),
    staffNotes: z.string().max(2000).optional(),
  })
  .refine((data) => Boolean(data.qrToken || data.bookingId), {
    message: "Cần cung cấp qrToken hoặc bookingId để Check-out",
  });

function handleSessionError(res: Response, err: unknown): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ message: err.message });
    return;
  }
  console.error("[catalog-booking-service/sessions] Error:", err);
  res.status(500).json({ message: "Lỗi xử lý phiên sử dụng (ServiceSession)" });
}

export function createSessionRouter(sessionService: SessionService): Router {
  const router = Router();

  router.use(authenticateViaIdentityService);

  // 1. Lấy danh sách các phiên QR (scope=customer | provider | all)
  router.get("/", async (req: AuthenticatedRequest, res: Response) => {
    try {
      const scope = typeof req.query.scope === "string" ? req.query.scope : undefined;
      const data = await sessionService.listSessions(req.user!, scope);
      res.json({ data, total: data.length });
    } catch (err) {
      handleSessionError(res, err);
    }
  });

  // 2. Lấy mã QR phiên sử dụng theo Booking ID
  router.get("/booking/:bookingId", async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidSchema.safeParse(req.params.bookingId);
    if (!idCheck.success) {
      res.status(400).json({ message: "Booking ID không đúng định dạng UUID" });
      return;
    }
    try {
      const data = await sessionService.getSessionByBooking(req.user!, idCheck.data);
      res.json({ data });
    } catch (err) {
      handleSessionError(res, err);
    }
  });

  // 3. Quét mã QR Check-in (CONFIRMED -> CHECKED_IN) — Chỉ PROVIDER / ADMIN
  router.post(
    "/check-in",
    authorizeRoles("PROVIDER", "ADMIN"),
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = checkInSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          message: "Dữ liệu Check-in không hợp lệ",
          errors: parsed.error.flatten().fieldErrors,
        });
        return;
      }
      try {
        const result = await sessionService.checkIn(req.user!, parsed.data);
        res.json({
          message: "Check-in bằng mã QR thành công! Đơn đã chuyển sang CHECKED_IN",
          data: result,
        });
      } catch (err) {
        handleSessionError(res, err);
      }
    }
  );

  // 4. Quét mã QR Check-out (CHECKED_IN -> COMPLETED + lưu staff_notes) — Chỉ PROVIDER / ADMIN
  router.post(
    "/check-out",
    authorizeRoles("PROVIDER", "ADMIN"),
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = checkOutSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          message: "Dữ liệu Check-out không hợp lệ",
          errors: parsed.error.flatten().fieldErrors,
        });
        return;
      }
      try {
        const result = await sessionService.checkOut(req.user!, parsed.data);
        res.json({
          message: "Check-out hoàn tất! Đơn đã chuyển sang COMPLETED",
          data: result,
        });
      } catch (err) {
        handleSessionError(res, err);
      }
    }
  );

  return router;
}