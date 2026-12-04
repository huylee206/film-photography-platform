import { NextFunction, Response } from "express";
import { AppError, AuthService } from "../services/auth.service";
import { AuthenticatedRequest, UserRole } from "../types/auth.types";

export function createAuthenticateJWT(authService: AuthService) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      res.status(401).json({ message: "Thiếu Bearer Access Token" });
      return;
    }

    const token = authHeader.slice(7).trim();
    try {
      req.user = authService.verifyAccessToken(token);
      next();
    } catch (err) {
      const status = err instanceof AppError ? err.statusCode : 401;
      const message = err instanceof Error ? err.message : "Unauthorized";
      res.status(status).json({ message });
    }
  };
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