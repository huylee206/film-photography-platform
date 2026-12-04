import { NextFunction, Response } from "express";
import { AuthenticatedRequest, AuthUserPayload, UserRole } from "../types/catalog.types";

const IDENTITY_SERVICE_URL =
  process.env.IDENTITY_SERVICE_URL || "http://identity-service:4001";
const INTERNAL_SERVICE_KEY =
  process.env.INTERNAL_SERVICE_KEY || "internal_soa_shared_secret_2026";

export async function authenticateViaIdentityService(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ message: "Thiếu Bearer Access Token" });
    return;
  }

  const token = authHeader.slice(7).trim();
  try {
    const verifyRes = await fetch(`${IDENTITY_SERVICE_URL}/internal/verify-token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-internal-key": INTERNAL_SERVICE_KEY,
      },
      body: JSON.stringify({ token }),
    });

    const data = (await verifyRes.json().catch(() => ({}))) as {
      valid?: boolean;
      user?: AuthUserPayload;
      message?: string;
    };

    if (!verifyRes.ok || !data.valid || !data.user) {
      res.status(401).json({
        message: data.message || "Token không hợp lệ hoặc đã hết hạn",
      });
      return;
    }

    req.user = data.user;
    next();
  } catch (err) {
    console.error("[catalog-booking-service] SOA verify-token error:", err);
    res.status(503).json({
      message: "Không thể kết nối tới identity-service để xác thực phiên đăng nhập",
    });
  }
}

export function authorizeRoles(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ message: "Chưa xác thực người dùng" });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        message: `Không đủ quyền truy cập. Yêu cầu một trong các vai trò: ${allowedRoles.join(", ")}`,
        currentRole: req.user.role,
      });
      return;
    }
    next();
  };
}