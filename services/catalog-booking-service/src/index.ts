import express, { Request, Response } from "express";
import helmet from "helmet";
import dotenv from "dotenv";
import { z } from "zod";
import { pool } from "./config/db";
import { CatalogRepository } from "./repositories/catalog.repository";
import { AppError, CatalogService } from "./services/catalog.service";
import {
  authenticateViaIdentityService,
  authorizeRoles,
} from "./middlewares/soa-auth.middleware";
import { AuthenticatedRequest, SpaceType } from "./types/catalog.types";
import { PackageRepository } from "./repositories/package.repository";
import { PackageService } from "./services/package.service";
import { createPackageRouter } from "./routes/package.routes";
import { BookingRepository } from "./repositories/booking.repository";
import { BookingService } from "./services/booking.service";
import { createBookingRouter } from "./routes/booking.routes";
import { VNPayPaymentStrategy } from "./domain/payment.strategy";
import { RedisEventPublisher } from "./events/redis-event.publisher";
import { PaymentRepository } from "./repositories/payment.repository";
import { PaymentService } from "./services/payment.service";
import { createPaymentRouter } from "./routes/payment.routes";
import { SessionRepository } from "./repositories/session.repository";
import { SessionService } from "./services/session.service";
import { createSessionRouter } from "./routes/session.routes";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 4002);

app.use(helmet());
app.use(express.json());

// Dependency Injection (SOLID DIP)
const catalogRepo = new CatalogRepository();
const catalogService = new CatalogService(catalogRepo);
const packageRepo = new PackageRepository();
const packageService = new PackageService(packageRepo, catalogRepo);
const bookingRepo = new BookingRepository();
const bookingService = new BookingService(bookingRepo, catalogRepo, packageRepo);
const paymentRepo = new PaymentRepository();
const paymentStrategy = new VNPayPaymentStrategy();
const eventPublisher = new RedisEventPublisher();
const sessionRepo = new SessionRepository();
const sessionService = new SessionService(sessionRepo, bookingRepo, eventPublisher);
const paymentService = new PaymentService(
  paymentRepo,
  bookingRepo,
  paymentStrategy,
  eventPublisher,
  sessionService
);

const uuidSchema = z.string().uuid("ID phải đúng định dạng UUID");

const createSpaceSchema = z.object({
  name: z.string().min(3, "Tên không gian tối thiểu 3 ký tự").max(200),
  spaceType: z.enum(["DARKROOM", "ANALOG_STUDIO", "HYBRID_LAB"]),
  description: z.string().max(2000).optional(),
  address: z.string().min(5, "Địa chỉ tối thiểu 5 ký tự").max(500),
  hourlyRate: z.coerce.number().min(0, "Giá thuê theo giờ không được âm"),
  capacity: z.coerce.number().int().min(1).max(100).default(2),
  dimensions: z.string().max(120).optional(),
  lightingSpec: z.string().max(1000).optional(),
  ventilationSpec: z.string().max(1000).optional(),
});

const updateSpaceSchema = createSpaceSchema.partial().extend({
  isActive: z.boolean().optional(),
});

const createEquipmentSchema = z.object({
  spaceId: z.string().uuid("spaceId phải là UUID hợp lệ"),
  name: z.string().min(2).max(150),
  category: z.string().min(2).max(80),
  serialNumber: z.string().max(100).optional(),
  hourlyRentalFee: z.coerce.number().min(0).default(0),
  conditionStatus: z.enum(["GOOD", "MAINTENANCE", "RETIRED"]).default("GOOD"),
});

const updateEquipmentSchema = createEquipmentSchema.omit({ spaceId: true }).partial();

const createConsumableSchema = z.object({
  name: z.string().min(2).max(150),
  materialType: z.string().min(2).max(80),
  unit: z.string().min(1).max(30),
  unitPrice: z.coerce.number().min(0),
  stockQuantity: z.coerce.number().int().min(0).default(0),
});

const updateConsumableSchema = createConsumableSchema.partial();

function handleError(res: Response, err: unknown): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ message: err.message });
    return;
  }
  const pgErr = err as { code?: string };
  if (pgErr?.code === "23505") {
    res.status(409).json({ message: "Dữ liệu bị trùng lặp (ví dụ: serialNumber đã tồn tại)" });
    return;
  }
  if (pgErr?.code === "22P02") {
    res.status(400).json({ message: "Định dạng tham số không hợp lệ" });
    return;
  }
  console.error("[catalog-booking-service] Error:", err);
  res.status(500).json({ message: "Lỗi hệ thống nội bộ tại catalog-booking-service" });
}

// ==================== 1. HEALTH CHECK ====================
app.get("/health", async (_req: Request, res: Response) => {
  let dbStatus = "disconnected";
  try {
    await pool.query("SELECT 1");
    dbStatus = "connected";
  } catch {
    dbStatus = "unreachable";
  }
  res.json({
    service: "catalog-booking-service",
    domain: "CreativeSpaces, Equipment, Consumables, Atomic GiST Booking & VNPay",
    port: PORT,
    schema: "catalog_booking",
    database: dbStatus,
    timestamp: new Date().toISOString(),
  });
});

// ==================== 2. CREATIVE SPACES (Core Flow 1) ====================
app.get("/api/v1/spaces", async (req: Request, res: Response) => {
  try {
    const typeRaw = typeof req.query.type === "string" ? req.query.type.toUpperCase() : undefined;
    const validTypes: SpaceType[] = ["DARKROOM", "ANALOG_STUDIO", "HYBRID_LAB"];
    const type = typeRaw && validTypes.includes(typeRaw as SpaceType)
      ? (typeRaw as SpaceType)
      : undefined;

    const q = typeof req.query.q === "string" ? req.query.q.trim() : undefined;
    const minPrice = req.query.minPrice !== undefined ? Number(req.query.minPrice) : undefined;
    const maxPrice = req.query.maxPrice !== undefined ? Number(req.query.maxPrice) : undefined;
    const minCapacity =
      req.query.minCapacity !== undefined ? Number(req.query.minCapacity) : undefined;
    const providerId = typeof req.query.providerId === "string" ? req.query.providerId : undefined;

    const spaces = await catalogService.listSpaces({
      type,
      q: q || undefined,
      minPrice: Number.isFinite(minPrice) ? minPrice : undefined,
      maxPrice: Number.isFinite(maxPrice) ? maxPrice : undefined,
      minCapacity: Number.isFinite(minCapacity) ? minCapacity : undefined,
      providerId,
    });

    res.json({ source: "postgres", data: spaces, total: spaces.length });
  } catch (err) {
    handleError(res, err);
  }
});

app.get("/api/v1/spaces/:id", async (req: Request, res: Response) => {
  const idCheck = uuidSchema.safeParse(req.params.id);
  if (!idCheck.success) {
    res.status(400).json({ message: "Space ID không đúng định dạng UUID" });
    return;
  }
  try {
    const detail = await catalogService.getSpaceDetail(idCheck.data);
    res.json({ data: detail });
  } catch (err) {
    handleError(res, err);
  }
});

app.post(
  "/api/v1/spaces",
  authenticateViaIdentityService,
  authorizeRoles("PROVIDER", "ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createSpaceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        message: "Dữ liệu tạo không gian không hợp lệ",
        errors: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    try {
      const created = await catalogService.createSpace(req.user!, parsed.data);
      res.status(201).json({ data: created });
    } catch (err) {
      handleError(res, err);
    }
  }
);

app.patch(
  "/api/v1/spaces/:id",
  authenticateViaIdentityService,
  authorizeRoles("PROVIDER", "ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ message: "Space ID không đúng định dạng UUID" });
      return;
    }
    const parsed = updateSpaceSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        message: "Dữ liệu cập nhật không hợp lệ",
        errors: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    try {
      const updated = await catalogService.updateSpace(req.user!, idCheck.data, parsed.data);
      res.json({ data: updated });
    } catch (err) {
      handleError(res, err);
    }
  }
);

app.delete(
  "/api/v1/spaces/:id",
  authenticateViaIdentityService,
  authorizeRoles("PROVIDER", "ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ message: "Space ID không đúng định dạng UUID" });
      return;
    }
    try {
      await catalogService.deleteSpace(req.user!, idCheck.data);
      res.json({ message: "Đã ngừng kích hoạt không gian thành công" });
    } catch (err) {
      handleError(res, err);
    }
  }
);

// ==================== 3. RESOURCES: EQUIPMENT & CONSUMABLES (Core Flow 2) ====================
app.get("/api/v1/resources", async (_req: Request, res: Response) => {
  try {
    const [equipment, consumables] = await Promise.all([
      catalogService.listEquipment({}),
      catalogService.listConsumables({}),
    ]);
    res.json({
      service: "catalog-booking-service",
      categories: ["REUSABLE_EQUIPMENT", "CONSUMABLE_MATERIAL"],
      equipment,
      consumables,
    });
  } catch (err) {
    handleError(res, err);
  }
});

app.get("/api/v1/resources/equipment", async (req: Request, res: Response) => {
  try {
    const spaceId = typeof req.query.spaceId === "string" ? req.query.spaceId : undefined;
    const category = typeof req.query.category === "string" ? req.query.category : undefined;
    const conditionStatus =
      typeof req.query.conditionStatus === "string" ? req.query.conditionStatus : undefined;

    const data = await catalogService.listEquipment({ spaceId, category, conditionStatus });
    res.json({ data, total: data.length });
  } catch (err) {
    handleError(res, err);
  }
});

app.post(
  "/api/v1/resources/equipment",
  authenticateViaIdentityService,
  authorizeRoles("PROVIDER", "ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createEquipmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        message: "Dữ liệu thiết bị không hợp lệ",
        errors: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    try {
      const created = await catalogService.createEquipment(req.user!, parsed.data);
      res.status(201).json({ data: created });
    } catch (err) {
      handleError(res, err);
    }
  }
);

app.patch(
  "/api/v1/resources/equipment/:id",
  authenticateViaIdentityService,
  authorizeRoles("PROVIDER", "ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ message: "Equipment ID không đúng định dạng UUID" });
      return;
    }
    const parsed = updateEquipmentSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        message: "Dữ liệu cập nhật thiết bị không hợp lệ",
        errors: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    try {
      const updated = await catalogService.updateEquipment(req.user!, idCheck.data, parsed.data);
      res.json({ data: updated });
    } catch (err) {
      handleError(res, err);
    }
  }
);

app.delete(
  "/api/v1/resources/equipment/:id",
  authenticateViaIdentityService,
  authorizeRoles("PROVIDER", "ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ message: "Equipment ID không đúng định dạng UUID" });
      return;
    }
    try {
      await catalogService.deleteEquipment(req.user!, idCheck.data);
      res.json({ message: "Đã xóa thiết bị thành công" });
    } catch (err) {
      handleError(res, err);
    }
  }
);

app.get("/api/v1/resources/consumables", async (req: Request, res: Response) => {
  try {
    const providerId = typeof req.query.providerId === "string" ? req.query.providerId : undefined;
    const materialType =
      typeof req.query.materialType === "string" ? req.query.materialType : undefined;
    const inStockOnly = req.query.inStockOnly === "true";

    const data = await catalogService.listConsumables({ providerId, materialType, inStockOnly });
    res.json({ data, total: data.length });
  } catch (err) {
    handleError(res, err);
  }
});

app.post(
  "/api/v1/resources/consumables",
  authenticateViaIdentityService,
  authorizeRoles("PROVIDER", "ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    const parsed = createConsumableSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        message: "Dữ liệu vật tư tiêu hao không hợp lệ",
        errors: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    try {
      const created = await catalogService.createConsumable(req.user!, parsed.data);
      res.status(201).json({ data: created });
    } catch (err) {
      handleError(res, err);
    }
  }
);

app.patch(
  "/api/v1/resources/consumables/:id",
  authenticateViaIdentityService,
  authorizeRoles("PROVIDER", "ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ message: "Consumable ID không đúng định dạng UUID" });
      return;
    }
    const parsed = updateConsumableSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        message: "Dữ liệu cập nhật vật tư không hợp lệ",
        errors: parsed.error.flatten().fieldErrors,
      });
      return;
    }
    try {
      const updated = await catalogService.updateConsumable(req.user!, idCheck.data, parsed.data);
      res.json({ data: updated });
    } catch (err) {
      handleError(res, err);
    }
  }
);

app.delete(
  "/api/v1/resources/consumables/:id",
  authenticateViaIdentityService,
  authorizeRoles("PROVIDER", "ADMIN"),
  async (req: AuthenticatedRequest, res: Response) => {
    const idCheck = uuidSchema.safeParse(req.params.id);
    if (!idCheck.success) {
      res.status(400).json({ message: "Consumable ID không đúng định dạng UUID" });
      return;
    }
    try {
      await catalogService.deleteConsumable(req.user!, idCheck.data);
      res.json({ message: "Đã xóa vật tư tiêu hao thành công" });
    } catch (err) {
      handleError(res, err);
    }
  }
);

// ==================== 4. SERVICE PACKAGES (Composite Pattern - FPDP-14) ====================
app.use("/api/v1/packages", createPackageRouter(packageService));

// ==================== 5. ATOMIC BOOKINGS (GiST + State Pattern - FPDP-15) ====================
app.use("/api/v1/bookings", createBookingRouter(bookingService));

// ==================== 6. PAYMENTS (Strategy Pattern + Redis EventBus - FPDP-17) ====================
app.use("/api/v1/payments", createPaymentRouter(paymentService));

// ==================== 7. SERVICE SESSIONS & QR CHECK-IN/OUT (FPDP-18) ====================
app.use("/api/v1/sessions", createSessionRouter(sessionService));

Promise.all([packageRepo.ensureTableExists(), bookingRepo.ensureTableExists(), sessionRepo.ensureTableExists()])
  .then(() => {
    app.listen(PORT, () => {
      console.log(`[catalog-booking-service] SOA Microservice listening on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error("[catalog-booking-service] Failed to initialize schemas:", err);
    process.exit(1);
  });