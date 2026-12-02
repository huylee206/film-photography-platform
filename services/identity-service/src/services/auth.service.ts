import bcrypt from "bcryptjs";
import crypto from "crypto";
import jwt from "jsonwebtoken";
import { UserRepository } from "../repositories/user.repository";
import { AuthUserPayload, UserRecord, UserRole } from "../types/auth.types";

const JWT_ACCESS_SECRET =
  process.env.JWT_ACCESS_SECRET || "change_me_access_secret_min_32_chars_2026";
const JWT_REFRESH_SECRET =
  process.env.JWT_REFRESH_SECRET || "change_me_refresh_secret_min_32_chars_2026";
const JWT_ACCESS_EXPIRES_IN = (process.env.JWT_ACCESS_EXPIRES_IN ||
  "15m") as jwt.SignOptions["expiresIn"];
const JWT_REFRESH_EXPIRES_IN = (process.env.JWT_REFRESH_EXPIRES_IN ||
  "7d") as jwt.SignOptions["expiresIn"];

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
  }
}

export class AuthService {
  constructor(private readonly userRepo: UserRepository) {}

  private hashToken(rawToken: string): string {
    return crypto.createHash("sha256").update(rawToken).digest("hex");
  }

  private sanitizeUser(user: UserRecord) {
    return {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      avatarUrl: user.avatar_url,
      phone: user.phone,
      role: user.role,
      isVerified: user.is_verified,
      createdAt: user.created_at,
    };
  }

  private async issueTokenPair(user: UserRecord) {
    const payload: AuthUserPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
    };

    const accessToken = jwt.sign(payload, JWT_ACCESS_SECRET, {
      expiresIn: JWT_ACCESS_EXPIRES_IN,
    });
    const refreshToken = jwt.sign(payload, JWT_REFRESH_SECRET, {
      expiresIn: JWT_REFRESH_EXPIRES_IN,
    });

    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    await this.userRepo.saveRefreshToken(user.id, this.hashToken(refreshToken), expiresAt);

    return { accessToken, refreshToken };
  }

  verifyAccessToken(token: string): AuthUserPayload {
    try {
      return jwt.verify(token, JWT_ACCESS_SECRET) as AuthUserPayload;
    } catch {
      throw new AppError(401, "Access token không hợp lệ hoặc đã hết hạn");
    }
  }

  async register(input: {
    email: string;
    password: string;
    fullName: string;
    phone?: string;
    role: Exclude<UserRole, "ADMIN">;
  }) {
    const existing = await this.userRepo.findByEmail(input.email);
    if (existing) {
      throw new AppError(409, "Email này đã được đăng ký");
    }

    const passwordHash = await bcrypt.hash(input.password, 10);
    const user = await this.userRepo.createLocalUser({
      email: input.email,
      passwordHash,
      fullName: input.fullName,
      phone: input.phone,
      role: input.role,
    });

    const tokens = await this.issueTokenPair(user);
    return {
      user: this.sanitizeUser(user),
      ...tokens,
    };
  }

  async login(input: { email: string; password: string }) {
    const user = await this.userRepo.findByEmail(input.email);
    if (!user || !user.password_hash) {
      throw new AppError(401, "Email hoặc mật khẩu không chính xác");
    }
    if (!user.is_active) {
      throw new AppError(403, "Tài khoản đã bị khóa");
    }

    const matched = await bcrypt.compare(input.password, user.password_hash);
    if (!matched) {
      throw new AppError(401, "Email hoặc mật khẩu không chính xác");
    }

    const tokens = await this.issueTokenPair(user);
    return {
      user: this.sanitizeUser(user),
      ...tokens,
    };
  }

  async refresh(refreshToken: string) {
    let decoded: AuthUserPayload;
    try {
      decoded = jwt.verify(refreshToken, JWT_REFRESH_SECRET) as AuthUserPayload;
    } catch {
      throw new AppError(401, "Refresh token không hợp lệ hoặc đã hết hạn");
    }

    const tokenHash = this.hashToken(refreshToken);
    const stored = await this.userRepo.findValidRefreshToken(tokenHash);
    if (!stored) {
      throw new AppError(401, "Refresh token đã bị thu hồi hoặc không tồn tại");
    }

    const user = await this.userRepo.findById(decoded.sub);
    if (!user || !user.is_active) {
      throw new AppError(403, "Tài khoản không khả dụng");
    }

    // Token Rotation: thu hồi token cũ và cấp cặp token mới
    await this.userRepo.revokeRefreshToken(tokenHash);
    const tokens = await this.issueTokenPair(user);
    return {
      user: this.sanitizeUser(user),
      ...tokens,
    };
  }

  async logout(refreshToken: string): Promise<void> {
    await this.userRepo.revokeRefreshToken(this.hashToken(refreshToken));
  }

  async getProfile(userId: string) {
    const user = await this.userRepo.findById(userId);
    if (!user) {
      throw new AppError(404, "Không tìm thấy người dùng");
    }
    return this.sanitizeUser(user);
  }

  getGoogleAuthUrl(): string {
    const clientId = process.env.GOOGLE_CLIENT_ID || "";
    const callbackUrl =
      process.env.GOOGLE_CALLBACK_URL || "http://localhost:4000/api/v1/auth/google/callback";

    if (!clientId || clientId === "your_google_oauth_client_id") {
      throw new AppError(
        501,
        "Chưa cấu hình GOOGLE_CLIENT_ID và GOOGLE_CLIENT_SECRET thật trong file .env"
      );
    }

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callbackUrl,
      response_type: "code",
      scope: "openid email profile",
      access_type: "offline",
      prompt: "consent",
    });

    return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
  }

  async handleGoogleCallback(code: string) {
    const clientId = process.env.GOOGLE_CLIENT_ID || "";
    const clientSecret = process.env.GOOGLE_CLIENT_SECRET || "";
    const callbackUrl =
      process.env.GOOGLE_CALLBACK_URL || "http://localhost:4000/api/v1/auth/google/callback";

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: callbackUrl,
        grant_type: "authorization_code",
      }),
    });

    if (!tokenRes.ok) {
      throw new AppError(401, "Không thể xác thực mã Google OAuth2");
    }

    const tokenData = (await tokenRes.json()) as { access_token?: string };
    if (!tokenData.access_token) {
      throw new AppError(401, "Thiếu Google access_token");
    }

    const profileRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    if (!profileRes.ok) {
      throw new AppError(401, "Không lấy được hồ sơ người dùng từ Google");
    }

    const profile = (await profileRes.json()) as {
      id: string;
      email: string;
      name?: string;
      picture?: string;
    };

    const user = await this.userRepo.upsertOAuthUser({
      email: profile.email,
      fullName: profile.name || profile.email.split("@")[0],
      avatarUrl: profile.picture,
      provider: "google",
      providerId: profile.id,
    });

    const tokens = await this.issueTokenPair(user);
    return {
      user: this.sanitizeUser(user),
      ...tokens,
    };
  }
}