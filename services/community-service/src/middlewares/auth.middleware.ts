import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";

export type UserRole = "CUSTOMER" | "PROVIDER" | "EXPERT" | "ADMIN";

export interface AuthUser {
  sub: string;
  email: string;
  role: UserRole;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
}

const IDENTITY_SERVICE_URL =
  process.env.IDENTITY_SERVICE_URL || "http://identity-service:4001";
const INTERNAL_SERVICE_KEY =
  process.env.INTERNAL_SERVICE_KEY || "internal_soa_shared_secret_2026";
const JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "change_me_access_secret_min_32_chars_2026";

export async function authenticate(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    res.status(401).json({ message: "Missing or invalid Authorization header" });
    return;
  }

  const token = authHeader.slice(7).trim();
  try {
    // 1. SOA Service-to-Service Token Introspection
    const verifyRes = await fetch(`${IDENTITY_SERVICE_URL}/internal/verify-token`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-internal-key": INTERNAL_SERVICE_KEY,
      },
      body: JSON.stringify({ token }),
    });

    if (verifyRes.ok) {
      const data = (await verifyRes.json()) as { valid: boolean; user?: AuthUser };
      if (data.valid && data.user) {
        req.user = data.user;
        next();
        return;
      }
    }
    res.status(401).json({ message: "Token rejected by identity-service" });
  } catch {
    // 2. Fallback local verification when running standalone without identity container
    try {
      const decoded = jwt.verify(token, JWT_ACCESS_SECRET) as AuthUser;
      req.user = decoded;
      next();
    } catch {
      res.status(401).json({ message: "Invalid or expired access token" });
    }
  }
}

export function authorizeRoles(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ message: "Unauthorized" });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        message: `Access denied. Required roles: ${allowedRoles.join(", ")}`,
      });
      return;
    }
    next();
  };
}