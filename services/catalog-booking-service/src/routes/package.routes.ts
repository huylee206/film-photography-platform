import { Request, Response, Router } from "express";
import { z } from "zod";
import {
  authenticateViaIdentityService,
  authorizeRoles,
} from "../middlewares/soa-auth.middleware";
import { AppError } from "../services/catalog.service";
import { PackageService } from "../services/package.service";
import { AuthenticatedRequest } from "../types/catalog.types";

const uuidSchema = z.string().uuid("ID phải đúng định dạng UUID");

const createPackageSchema = z.object({
  name: z.string().min(3, "Tên gói tối thiểu 3 ký tự").max(180),
  description: z.string().max(2000).optional(),
  durationHours: z.coerce.number().int().min(1).max(24).default(3),
  bundlePrice: z.coerce.number().min(0).optional(),
  discountRate: z.coerce.number().min(0).max(0.8).optional(),
  items: z
    .array(
      z.object({
        componentType: z.enum(["SPACE", "EQUIPMENT", "CONSUMABLE"]),
        componentId: z.string().uuid("componentId phải là UUID hợp lệ"),
        quantity: z.coerce.number().int().min(1).default(1),
      })
    )
    .min(1, "Gói dịch vụ phải có ít nhất 1 thành phần"),
});

const quotePackageSchema = z.object({
  startTime: z.string().datetime("startTime phải là chuỗi ISO-8601"),
  endTime: z.string().datetime("endTime phải là chuỗi ISO-8601"),
});

function handlePackageError(res: Response, err: unknown): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ message: err.message });
    return;
  }
  const pgErr = err as { code?: string };
  if (pgErr?.code === "23505") {
    res.status(409).json({ message: "Thành phần bị trùng lặp trong cùng một gói dịch vụ" });
    return;
  }
  console.error("[catalog-booking-service/packages] Error:", err);
  res.status(500).json({ message: "Lỗi xử lý gói dịch vụ (ServicePackage)" });
}

export function createPackageRouter(packageService: PackageService): Router {
  const router = Router();

  router.get("/", async (req: Request, res: Response) => {
    try {
      const providerId =
        typeof req.query.providerId === "string" ? req.query.providerId : undefined;
      const data = await packageService.listPackages(providerId);
      res.json({ pattern: "Composite (IBookableComponent)", data, total: data.length });
    } catch (err) {
      handlePackageError(res, err);
    }
  });

  router.get("/:id", async (req: Request, res: Response) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ message: "Package ID không đúng định dạng UUID" });
      return;
    }
    try {
      const data = await packageService.getPackageDetail(idCheck.data);
      res.json({ data });
    } catch (err) {
      handlePackageError(res, err);
    }
  });

  router.post(
    "/",
    authenticateViaIdentityService,
    authorizeRoles("PROVIDER", "ADMIN"),
    async (req: AuthenticatedRequest, res: Response) => {
      const parsed = createPackageSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          message: "Dữ liệu tạo gói dịch vụ không hợp lệ",
          errors: parsed.error.flatten().fieldErrors,
        });
        return;
      }
      try {
        const created = await packageService.createPackage(req.user!, parsed.data);
        res.status(201).json({ data: created });
      } catch (err) {
        handlePackageError(res, err);
      }
    }
  );

  router.post("/:id/quote", async (req: Request, res: Response) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ message: "Package ID không đúng định dạng UUID" });
      return;
    }
    const parsed = quotePackageSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        message: "Khung giờ kiểm tra không hợp lệ",
        errors: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    try {
      const result = await packageService.quoteAndCheckAvailability(
        idCheck.data,
        new Date(parsed.data.startTime),
        new Date(parsed.data.endTime)
      );
      res.json({ data: result });
    } catch (err) {
      handlePackageError(res, err);
    }
  });

  router.delete(
    "/:id",
    authenticateViaIdentityService,
    authorizeRoles("PROVIDER", "ADMIN"),
    async (req: AuthenticatedRequest, res: Response) => {
      const idCheck = uuidSchema.safeParse(req.params.id);
      if (!idCheck.success) {
        res.status(400).json({ message: "Package ID không đúng định dạng UUID" });
        return;
      }
      try {
        await packageService.deletePackage(req.user!, idCheck.data);
        res.json({ message: "Đã ngừng kinh doanh gói dịch vụ thành công" });
      } catch (err) {
        handlePackageError(res, err);
      }
    }
  );

  return router;
}