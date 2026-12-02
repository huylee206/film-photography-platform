import { pool } from "../config/db";

export interface ServiceSessionRecord {
  id: string;
  booking_id: string;
  qr_token: string;
  checked_in_at: Date | null;
  checked_out_at: Date | null;
  staff_notes: string | null;
  created_at: Date;
}

export interface SessionWithBookingRecord extends ServiceSessionRecord {
  booking_status: string;
  customer_id: string;
  space_id: string;
  space_name: string;
  space_provider_id: string;
  start_time: Date;
  end_time: Date;
}

export class SessionRepository {
  async ensureTableExists(): Promise<void> {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS catalog_booking.service_sessions (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        booking_id UUID UNIQUE NOT NULL REFERENCES catalog_booking.bookings(id) ON DELETE CASCADE,
        qr_token VARCHAR(128) UNIQUE NOT NULL,
        checked_in_at TIMESTAMPTZ,
        checked_out_at TIMESTAMPTZ,
        staff_notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);

    await pool.query(`
      ALTER TABLE catalog_booking.service_sessions
      ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
    `);
  }

  async findByBookingId(bookingId: string): Promise<ServiceSessionRecord | null> {
    const res = await pool.query<ServiceSessionRecord>(
      `SELECT id, booking_id, qr_token, checked_in_at, checked_out_at, staff_notes, created_at
       FROM catalog_booking.service_sessions
       WHERE booking_id = $1`,
      [bookingId]
    );
    return res.rows[0] || null;
  }

  async findByQrToken(qrToken: string): Promise<ServiceSessionRecord | null> {
    const res = await pool.query<ServiceSessionRecord>(
      `SELECT id, booking_id, qr_token, checked_in_at, checked_out_at, staff_notes, created_at
       FROM catalog_booking.service_sessions
       WHERE qr_token = $1`,
      [qrToken]
    );
    return res.rows[0] || null;
  }

  async createIfNotExists(bookingId: string, qrToken: string): Promise<ServiceSessionRecord> {
    const existing = await this.findByBookingId(bookingId);
    if (existing) {
      return existing;
    }

    const res = await pool.query<ServiceSessionRecord>(
      `INSERT INTO catalog_booking.service_sessions (booking_id, qr_token)
       VALUES ($1, $2)
       RETURNING id, booking_id, qr_token, checked_in_at, checked_out_at, staff_notes, created_at`,
      [bookingId, qrToken]
    );
    return res.rows[0];
  }

  async listSessions(filter: {
    customerId?: string;
    providerId?: string;
  }): Promise<SessionWithBookingRecord[]> {
    const conditions: string[] = [];
    const values: unknown[] = [];

    if (filter.customerId) {
      values.push(filter.customerId);
      conditions.push(`b.customer_id = $${values.length}`);
    }
    if (filter.providerId) {
      values.push(filter.providerId);
      conditions.push(`s.provider_id = $${values.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const res = await pool.query<SessionWithBookingRecord>(
      `SELECT ss.id, ss.booking_id, ss.qr_token, ss.checked_in_at, ss.checked_out_at,
              ss.staff_notes, ss.created_at,
              b.status AS booking_status,
              b.customer_id,
              b.space_id,
              s.name AS space_name,
              s.provider_id AS space_provider_id,
              lower(b.time_slot) AS start_time,
              upper(b.time_slot) AS end_time
       FROM catalog_booking.service_sessions ss
       JOIN catalog_booking.bookings b ON b.id = ss.booking_id
       JOIN catalog_booking.creative_spaces s ON s.id = b.space_id
       ${whereClause}
       ORDER BY ss.created_at DESC`,
      values
    );
    return res.rows;
  }

  async checkInAtomic(sessionId: string, bookingId: string): Promise<ServiceSessionRecord | null> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const bookingRes = await client.query(
        `UPDATE catalog_booking.bookings
         SET status = 'CHECKED_IN'
         WHERE id = $1 AND status = 'CONFIRMED'
         RETURNING id`,
        [bookingId]
      );
      if (bookingRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return null;
      }

      const sessionRes = await client.query<ServiceSessionRecord>(
        `UPDATE catalog_booking.service_sessions
         SET checked_in_at = NOW()
         WHERE id = $1
         RETURNING id, booking_id, qr_token, checked_in_at, checked_out_at, staff_notes, created_at`,
        [sessionId]
      );

      await client.query("COMMIT");
      return sessionRes.rows[0] || null;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async checkOutAtomic(
    sessionId: string,
    bookingId: string,
    staffNotes?: string
  ): Promise<ServiceSessionRecord | null> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const bookingRes = await client.query(
        `UPDATE catalog_booking.bookings
         SET status = 'COMPLETED'
         WHERE id = $1 AND status = 'CHECKED_IN'
         RETURNING id`,
        [bookingId]
      );
      if (bookingRes.rowCount === 0) {
        await client.query("ROLLBACK");
        return null;
      }

      const sessionRes = await client.query<ServiceSessionRecord>(
        `UPDATE catalog_booking.service_sessions
         SET checked_out_at = NOW(),
             staff_notes = COALESCE($2, staff_notes)
         WHERE id = $1
         RETURNING id, booking_id, qr_token, checked_in_at, checked_out_at, staff_notes, created_at`,
        [sessionId, staffNotes || null]
      );

      await client.query("COMMIT");
      return sessionRes.rows[0] || null;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }
}