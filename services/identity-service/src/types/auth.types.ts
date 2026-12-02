import { Request } from "express";

export type UserRole = "CUSTOMER" | "PROVIDER" | "EXPERT" | "ADMIN";

export interface UserRecord {
  id: string;
  email: string;
  password_hash: string | null;
  full_name: string;
  avatar_url: string | null;
  phone: string | null;
  role: UserRole;
  oauth_provider: string | null;
  oauth_provider_id: string | null;
  is_verified: boolean;
  is_active: boolean;
  created_at: Date;
}

export interface AuthUserPayload {
  sub: string;
  email: string;
  role: UserRole;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUserPayload;
}