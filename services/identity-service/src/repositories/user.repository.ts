import { pool } from "../config/db";
import { UserRecord, UserRole } from "../types/auth.types";

export class UserRepository {
  async findByEmail(email: string): Promise<UserRecord | null> {
    const res = await pool.query<UserRecord>(
      `SELECT id, email, password_hash, full_name, avatar_url, phone, role,
              oauth_provider, oauth_provider_id, is_verified, is_active, created_at
       FROM identity.users
       WHERE email = $1`,
      [email.toLowerCase()]
    );
    return res.rows[0] || null;
  }

  async findById(id: string): Promise<UserRecord | null> {
    const res = await pool.query<UserRecord>(
      `SELECT id, email, password_hash, full_name, avatar_url, phone, role,
              oauth_provider, oauth_provider_id, is_verified, is_active, created_at
       FROM identity.users
       WHERE id = $1`,
      [id]
    );
    return res.rows[0] || null;
  }

  async createLocalUser(params: {
    email: string;
    passwordHash: string;
    fullName: string;
    phone?: string;
    role: UserRole;
  }): Promise<UserRecord> {
    const res = await pool.query<UserRecord>(
      `INSERT INTO identity.users (email, password_hash, full_name, phone, role, is_verified)
       VALUES ($1, $2, $3, $4, $5, FALSE)
       RETURNING id, email, password_hash, full_name, avatar_url, phone, role,
                 oauth_provider, oauth_provider_id, is_verified, is_active, created_at`,
      [
        params.email.toLowerCase(),
        params.passwordHash,
        params.fullName,
        params.phone || null,
        params.role,
      ]
    );
    return res.rows[0];
  }

  async upsertOAuthUser(params: {
    email: string;
    fullName: string;
    avatarUrl?: string;
    provider: string;
    providerId: string;
  }): Promise<UserRecord> {
    const res = await pool.query<UserRecord>(
      `INSERT INTO identity.users (
         email, full_name, avatar_url, role, oauth_provider, oauth_provider_id, is_verified
       )
       VALUES ($1, $2, $3, 'CUSTOMER', $4, $5, TRUE)
       ON CONFLICT (email) DO UPDATE SET
         full_name = EXCLUDED.full_name,
         avatar_url = COALESCE(EXCLUDED.avatar_url, identity.users.avatar_url),
         oauth_provider = EXCLUDED.oauth_provider,
         oauth_provider_id = EXCLUDED.oauth_provider_id,
         is_verified = TRUE,
         updated_at = NOW()
       RETURNING id, email, password_hash, full_name, avatar_url, phone, role,
                 oauth_provider, oauth_provider_id, is_verified, is_active, created_at`,
      [
        params.email.toLowerCase(),
        params.fullName,
        params.avatarUrl || null,
        params.provider,
        params.providerId,
      ]
    );
    return res.rows[0];
  }

  async saveRefreshToken(userId: string, tokenHash: string, expiresAt: Date): Promise<void> {
    await pool.query(
      `INSERT INTO identity.refresh_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, $3)`,
      [userId, tokenHash, expiresAt]
    );
  }

  async findValidRefreshToken(tokenHash: string): Promise<{ id: string; user_id: string } | null> {
    const res = await pool.query<{ id: string; user_id: string }>(
      `SELECT id, user_id
       FROM identity.refresh_tokens
       WHERE token_hash = $1
         AND revoked_at IS NULL
         AND expires_at > NOW()`,
      [tokenHash]
    );
    return res.rows[0] || null;
  }

  async revokeRefreshToken(tokenHash: string): Promise<void> {
    await pool.query(
      `UPDATE identity.refresh_tokens
       SET revoked_at = NOW()
       WHERE token_hash = $1 AND revoked_at IS NULL`,
      [tokenHash]
    );
  }

  async listUsersSummary(): Promise<Array<Pick<UserRecord, "id" | "email" | "full_name" | "role" | "is_active" | "created_at">>> {
    const res = await pool.query(
      `SELECT id, email, full_name, role, is_active, created_at
       FROM identity.users
       ORDER BY created_at DESC`
    );
    return res.rows;
  }
}