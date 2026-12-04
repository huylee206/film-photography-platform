import express, { Request, Response } from "express";
import helmet from "helmet";
import dotenv from "dotenv";
import { z } from "zod";
import { pool } from "./config/db";
import { UserRepository } from "./repositories/user.repository";
import { AppError, AuthService } from "./services/auth.service";
import { authorizeRoles, createAuthenticateJWT } from "./middlewares/auth.middleware";
import { AuthenticatedRequest } from "./types/auth.types";

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT || 4001);
const INTERNAL_SERVICE_KEY =
  process.env.INTERNAL_SERVICE_KEY || "internal_soa_shared_secret_2026";

app.use(helmet());
app.use(express.json());

// Dependency Injection (SOLID DIP)
const userRepo = new UserRepository();
const authService = new AuthService(userRepo);
const authenticateJWT = createAuthenticateJWT(authService);

// Zod Validation Schemas (không cho phép tự đăng ký quyền ADMIN công khai)
const registerSchema = z.object({
  email: z.string().email("Email không đúng định dạng"),
  password: z.string().min(8, "Mật khẩu phải tối thiểu 8 ký tự"),
  fullName: z.string().min(2, "Họ tên phải tối thiểu 2 ký tự").max(150),
  phone: z.string().max(20).optional(),
  role: z.enum(["CUSTOMER", "PROVIDER", "EXPERT"]).default("CUSTOMER"),
});

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(1, "Thiếu refreshToken"),
});

function handleError(res: Response, err: unknown): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ message: err.message });
    return;
  }
  console.error("[identity-service] Error:", err);
  res.status(500).json({ message: "Lỗi hệ thống nội bộ tại identity-service" });
}

// 1. Health check
app.get("/health", async (_req: Request, res: Response) => {
  let dbStatus = "disconnected";
  try {
    await pool.query("SELECT 1");
    dbStatus = "connected";
  } catch {
    dbStatus = "unreachable";
  }
  res.json({
    service: "identity-service",
    domain: "Authentication, OAuth2 & 4-Role RBAC",
    port: PORT,
    schema: "identity",
    database: dbStatus,
    timestamp: new Date().toISOString(),
  });
});

// 2. SOA Internal Service Contract: Token Introspection cho các Microservice khác
app.post("/internal/verify-token", (req: Request, res: Response) => {
  const internalKey = req.headers["x-internal-key"];
  if (internalKey && internalKey !== INTERNAL_SERVICE_KEY) {
    res.status(403).json({ valid: false, message: "Invalid internal service key" });
    return;
  }

  const { token } = req.body as { token?: string };
  if (!token) {
    res.status(400).json({ valid: false, message: "Missing token" });
    return;
  }

  try {
    const user = authService.verifyAccessToken(token);
    res.json({ valid: true, user });
  } catch {
    res.status(401).json({ valid: false, message: "Invalid or expired token" });
  }
});

// 3. Auth Endpoints (JWT + Refresh Token Rotation + Logout)
app.post("/api/v1/auth/register", async (req: Request, res: Response) => {
  const parsed = registerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({
      message: "Dữ liệu đăng ký không hợp lệ",
      errors: parsed.error.flatten().fieldErrors,
    });
    return;
  }
  try {
    const result = await authService.register(parsed.data);
    res.status(201).json(result);
  } catch (err) {
    handleError(res, err);
  }
});

app.post("/api/v1/auth/login", async (req: Request, res: Response) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Email hoặc mật khẩu không hợp lệ" });
    return;
  }
  try {
    const result = await authService.login(parsed.data);
    res.json(result);
  } catch (err) {
    handleError(res, err);
  }
});

app.post("/api/v1/auth/refresh", async (req: Request, res: Response) => {
  const parsed = refreshSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Thiếu refreshToken" });
    return;
  }
  try {
    const result = await authService.refresh(parsed.data.refreshToken);
    res.json(result);
  } catch (err) {
    handleError(res, err);
  }
});

app.post("/api/v1/auth/logout", async (req: Request, res: Response) => {
  const parsed = refreshSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Thiếu refreshToken" });
    return;
  }
  try {
    await authService.logout(parsed.data.refreshToken);
    res.json({ message: "Đăng xuất thành công" });
  } catch (err) {
    handleError(res, err);
  }
});

// 4. Google OAuth 2.0 Endpoints
app.get("/api/v1/auth/google", (_req: Request, res: Response) => {
  try {
    const authUrl = authService.getGoogleAuthUrl();
    res.redirect(authUrl);
  } catch (err) {
    handleError(res, err);
  }
});

app.get("/api/v1/auth/google/callback", async (req: Request, res: Response) => {
  const code = typeof req.query.code === "string" ? req.query.code : "";
  if (!code) {
    res.status(400).json({ message: "Thiếu authorization code từ Google" });
    return;
  }
  try {
    const result = await authService.handleGoogleCallback(code);
    res.json(result);
  } catch (err) {
    handleError(res, err);
  }
});

// 5. Protected & 4-Role RBAC Endpoints
app.get("/api/v1/users/me", authenticateJWT, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const profile = await authService.getProfile(req.user!.sub);
    res.json({ user: profile });
  } catch (err) {
    handleError(res, err);
  }
});

// Chỉ ADMIN mới được xem danh sách toàn bộ tài khoản
app.get(
  "/api/v1/users",
  authenticateJWT,
  authorizeRoles("ADMIN"),
  async (_req: AuthenticatedRequest, res: Response) => {
    try {
      const users = await userRepo.listUsersSummary();
      res.json({ data: users, total: users.length });
    } catch (err) {
      handleError(res, err);
    }
  }
);

// Endpoint kiểm chứng RBAC cho PROVIDER / EXPERT
app.get(
  "/api/v1/users/provider-zone",
  authenticateJWT,
  authorizeRoles("PROVIDER", "ADMIN"),
  (req: AuthenticatedRequest, res: Response) => {
    res.json({
      message: "Truy cập khu vực Service Provider thành công",
      role: req.user?.role,
    });
  }
);

app.listen(PORT, () => {
  console.log(`[identity-service] SOA Microservice listening on port ${PORT}`);
});