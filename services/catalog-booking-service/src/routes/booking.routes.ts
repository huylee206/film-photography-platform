import { Response, Router } from "express";
import { z } from "zod";
import { BookingStatus } from "../domain/booking.state";
import {
  authenticateViaIdentityService,
  authorizeRoles,
} from "../middlewares/soa-auth.middleware";
import { BookingService } from "../services/booking.service";
import { AppError } from "../services/catalog.service";
import { AuthenticatedRequest } from "../types/catalog.types";

const uuidSchema = z.string().uuid("ID phải đúng định dạng UUID");

const createBookingSchema = z
  .object({
    spaceId: z.string().uuid("spaceId phải là UUID hợp lệ").optional(),
    packageId: z.string().uuid("packageId phải là UUID hợp lệ").optional(),
    startTime: z.string().datetime({ offset: true, message: "startTime phải đúng chuẩn ISO-8601" }),
    endTime: z.string().datetime({ offset: true, message: "endTime phải đúng chuẩn ISO-8601" }),
    equipmentIds: z.array(z.string().uuid()).optional(),
    consumables: z
      .array(
        z.object({
          consumableId: z.string().uuid(),
          quantity: z.coerce.number().int().min(1),
        })
      )
      .optional(),
  })
  .refine((data) => Boolean(data.spaceId || data.packageId), {
    message: "Phải cung cấp ít nhất spaceId hoặc packageId",
  });

const transitionStatusSchema = z.object({
  status: z.enum(["PENDING_PAYMENT", "CONFIRMED", "CHECKED_IN", "COMPLETED", "CANCELLED"]),
});

function handleBookingError(res: Response, err: unknown): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ message: err.message });
    return;
  }
  console.error("[catalog-booking-service/bookings] Error:", err);
  res.status(500).json({ message: "Lỗi xử lý đơn đặt chỗ (Booking)" });
}

export function createBookingRouter(bookingService: BookingService): Router {
  const router = Router();

  router.use(authenticateViaIdentityService);

  router.get("/", async (req: AuthenticatedRequest, res: Response) => {
    try {
      const scope = typeof req.query.scope === "string" ? req.query.scope : undefined;
      const statusRaw =
        typeof req.query.status === "string" ? req.query.status.toUpperCase() : undefined;
      const validStatuses: BookingStatus[] = [
        "PENDING_PAYMENT",
        "CONFIRMED",
        "CHECKED_IN",
        "COMPLETED",
        "CANCELLED",
      ];
      const status =
        statusRaw && validStatuses.includes(statusRaw as BookingStatus)
          ? (statusRaw as BookingStatus)
          : undefined;

      const data = await bookingService.listBookings(req.user!, scope, status);
      res.json({ data, total: data.length });
    } catch (err) {
      handleBookingError(res, err);
    }
  });

  router.get("/:id", async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ message: "Booking ID không đúng định dạng UUID" });
      return;
    }
    try {
      const data = await bookingService.getBookingDetail(req.user!, idCheck.data);
      res.json({ data });
    } catch (err) {
      handleBookingError(res, err);
    }
  });

  router.post("/", async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createBookingSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        message: "Dữ liệu đặt chỗ không hợp lệ",
        errors: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    try {
      const created = await bookingService.createBooking(req.user!, parsed.data);
      res.status(201).json({
        concurrencyControl: "PostgreSQL EXCLUDE USING gist (tstzrange)",
        data: created,
      });
    } catch (err) {
      handleBookingError(res, err);
    }
  });

  router.post("/:id/cancel", async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ message: "Booking ID không đúng định dạng UUID" });
      return;
    }
    try {
      const cancelled = await bookingService.cancelBooking(req.user!, idCheck.data);
      res.json({
        message: "Đã hủy đơn và tự động giải phóng phòng, thiết bị & vật tư",
        data: cancelled,
      });
    } catch (err) {
      handleBookingError(res, err);
    }
  });

  router.patch(
    "/:id/status",
    authorizeRoles("PROVIDER", "ADMIN"),
    async (req: AuthenticatedRequest, res: Response) => {
      const idCheck = uuidSchema.safeParse(req.params.id);
      if (!idCheck.success) {
        res.status(400).json({ message: "Booking ID không đúng định dạng UUID" });
        return;
      }
      const parsed = transitionStatusSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ message: "Trạng thái đích không hợp lệ" });
        return;
      }
      try {
        const updated = await bookingService.transitionStatus(
          req.user!,
          idCheck.data,
          parsed.data.status
        );
        res.json({ data: updated });
      } catch (err) {
        handleBookingError(res, err);
      }
    }
  );

  return router;
}