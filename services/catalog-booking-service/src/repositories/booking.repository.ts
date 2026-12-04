import { pool } from "../config/db";
import { BookingStatus } from "../domain/booking.state";

export interface BookingRecord {
  id: string;
  customer_id: string;
  space_id: string;
  package_id: string | null;
  start_time: Date;
  end_time: Date;
  total_amount: string;
  status: BookingStatus;
  created_at: Date;
  space_name?: string;
  space_provider_id?: string;
}

export interface BookingEquipmentRecord {
  id: string;
  booking_id: string;
  equipment_id: string;
  equipment_name?: string;
  fee: string;
  is_active: boolean;
}

export interface BookingConsumableRecord {
  id: string;
  booking_id: string;
  consumable_id: string;
  consumable_name?: string;
  quantity: number;
  unit_price: string;
  is_restored: boolean;
}

export class InsufficientStockError extends Error {
  constructor(public readonly consumableId: string) {
    super(`Vật tư tiêu hao (ID: ${consumableId}) không đủ tồn kho để giữ chỗ`);
  }
}

export class BookingRepository {
  async ensureTableExists(): Promise<void> {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS catalog_booking.booking_consumable_items (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        booking_id UUID NOT NULL REFERENCES catalog_booking.bookings(id) ON DELETE CASCADE,
        consumable_id UUID NOT NULL REFERENCES catalog_booking.consumable_materials(id),
        quantity INT NOT NULL CHECK (quantity > 0),
        unit_price NUMERIC(12, 2) NOT NULL CHECK (unit_price >= 0),
        is_restored BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
      );
    `);
  }

  async createAtomicBooking(params: {
    customerId: string;
    spaceId: string;
    packageId?: string | null;
    startTime: Date;
    endTime: Date;
    totalAmount: number;
    equipmentItems: Array<{ equipmentId: string; fee: number }>;
    consumableItems: Array<{ consumableId: string; quantity: number; unitPrice: number }>;
  }): Promise<{
    booking: BookingRecord;
    equipmentItems: BookingEquipmentRecord[];
    consumableItems: BookingConsumableRecord[];
  }> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      // 0. Tuần tự hóa các giao dịch tranh chấp CÙNG 1 phòng để triệt deadlock 40P01 trên chỉ mục GiST
      // (Khóa tự động giải phóng ngay khi COMMIT hoặc ROLLBACK; các phòng khác nhau vẫn chạy song song)
      await client.query("SELECT pg_advisory_xact_lock(1, hashtext($1))", [
        params.spaceId,
      ]);

      // 1. Khóa phòng bằng ràng buộc EXCLUDE USING gist trên catalog_booking.bookings
      const bookingRes = await client.query<BookingRecord>(
        `INSERT INTO catalog_booking.bookings (
           customer_id, space_id, package_id, time_slot, total_amount, status
         )
         VALUES (
           $1, $2, $3,
           tstzrange($4::timestamptz, $5::timestamptz, '[)'),
           $6, 'PENDING_PAYMENT'
         )
         RETURNING id, customer_id, space_id, package_id,
                   lower(time_slot) AS start_time,
                   upper(time_slot) AS end_time,
                   total_amount, status, created_at`,
        [
          params.customerId,
          params.spaceId,
          params.packageId || null,
          params.startTime.toISOString(),
          params.endTime.toISOString(),
          params.totalAmount,
        ]
      );
      const booking = bookingRes.rows[0];

      // 2. Khóa đồng thời từng thiết bị bằng EXCLUDE USING gist trên booking_equipment_items
      const insertedEq: BookingEquipmentRecord[] = [];
      for (const eq of params.equipmentItems) {
        const eqRes = await client.query<BookingEquipmentRecord>(
          `INSERT INTO catalog_booking.booking_equipment_items (
             booking_id, equipment_id, time_slot, fee, is_active
           )
           VALUES (
             $1, $2,
             tstzrange($3::timestamptz, $4::timestamptz, '[)'),
             $5, TRUE
           )
           RETURNING id, booking_id, equipment_id, fee, is_active`,
          [
            booking.id,
            eq.equipmentId,
            params.startTime.toISOString(),
            params.endTime.toISOString(),
            eq.fee,
          ]
        );
        insertedEq.push(eqRes.rows[0]);
      }

      // 3. Trừ tồn kho vật tư tiêu hao nguyên tử (chống âm kho khi nhiều đơn đặt cùng lúc)
      const insertedMat: BookingConsumableRecord[] = [];
      for (const mat of params.consumableItems) {
        const deductRes = await client.query(
          `UPDATE catalog_booking.consumable_materials
           SET stock_quantity = stock_quantity - $1
           WHERE id = $2 AND stock_quantity >= $1
           RETURNING id`,
          [mat.quantity, mat.consumableId]
        );
        if (deductRes.rowCount === 0) {
          throw new InsufficientStockError(mat.consumableId);
        }

        const matRes = await client.query<BookingConsumableRecord>(
          `INSERT INTO catalog_booking.booking_consumable_items (
             booking_id, consumable_id, quantity, unit_price, is_restored
           )
           VALUES ($1, $2, $3, $4, FALSE)
           RETURNING id, booking_id, consumable_id, quantity, unit_price, is_restored`,
          [booking.id, mat.consumableId, mat.quantity, mat.unitPrice]
        );
        insertedMat.push(matRes.rows[0]);
      }

      await client.query("COMMIT");
      return {
        booking,
        equipmentItems: insertedEq,
        consumableItems: insertedMat,
      };
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  async findBookings(filter: {
    customerId?: string;
    providerId?: string;
    status?: BookingStatus;
  }): Promise<BookingRecord[]> {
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
    if (filter.status) {
      values.push(filter.status);
      conditions.push(`b.status = $${values.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
    const res = await pool.query<BookingRecord>(
      `SELECT b.id, b.customer_id, b.space_id, b.package_id,
              lower(b.time_slot) AS start_time,
              upper(b.time_slot) AS end_time,
              b.total_amount, b.status, b.created_at,
              s.name AS space_name,
              s.provider_id AS space_provider_id
       FROM catalog_booking.bookings b
       JOIN catalog_booking.creative_spaces s ON s.id = b.space_id
       ${whereClause}
       ORDER BY b.created_at DESC`,
      values
    );
    return res.rows;
  }

  async findBookingById(id: string): Promise<BookingRecord | null> {
    const res = await pool.query<BookingRecord>(
      `SELECT b.id, b.customer_id, b.space_id, b.package_id,
              lower(b.time_slot) AS start_time,
              upper(b.time_slot) AS end_time,
              b.total_amount, b.status, b.created_at,
              s.name AS space_name,
              s.provider_id AS space_provider_id
       FROM catalog_booking.bookings b
       JOIN catalog_booking.creative_spaces s ON s.id = b.space_id
       WHERE b.id = $1`,
      [id]
    );
    return res.rows[0] || null;
  }

  async findEquipmentByBookingId(bookingId: string): Promise<BookingEquipmentRecord[]> {
    const res = await pool.query<BookingEquipmentRecord>(
      `SELECT bi.id, bi.booking_id, bi.equipment_id, bi.fee, bi.is_active,
              e.name AS equipment_name
       FROM catalog_booking.booking_equipment_items bi
       JOIN catalog_booking.reusable_equipment e ON e.id = bi.equipment_id
       WHERE bi.booking_id = $1`,
      [bookingId]
    );
    return res.rows;
  }

  async findConsumablesByBookingId(bookingId: string): Promise<BookingConsumableRecord[]> {
    const res = await pool.query<BookingConsumableRecord>(
      `SELECT bc.id, bc.booking_id, bc.consumable_id, bc.quantity, bc.unit_price, bc.is_restored,
              c.name AS consumable_name
       FROM catalog_booking.booking_consumable_items bc
       JOIN catalog_booking.consumable_materials c ON c.id = bc.consumable_id
       WHERE bc.booking_id = $1`,
      [bookingId]
    );
    return res.rows;
  }

  async updateStatusAndReleaseIfCancelled(
    bookingId: string,
    newStatus: BookingStatus
  ): Promise<BookingRecord | null> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      // Khi chuyển sang CANCELLED, trigger trg_release_equipment_on_cancel tự set is_active = FALSE
      const updatedRes = await client.query<BookingRecord>(
        `UPDATE catalog_booking.bookings
         SET status = $1
         WHERE id = $2
         RETURNING id, customer_id, space_id, package_id,
                   lower(time_slot) AS start_time,
                   upper(time_slot) AS end_time,
                   total_amount, status, created_at`,
        [newStatus, bookingId]
      );
      const updated = updatedRes.rows[0];
      if (!updated) {
        await client.query("ROLLBACK");
        return null;
      }

      // Nếu hủy đơn thì hoàn lại tồn kho vật tư tiêu hao đã giữ trước đó
      if (newStatus === "CANCELLED") {
        const itemsRes = await client.query<{ id: string; consumable_id: string; quantity: number }>(
          `SELECT id, consumable_id, quantity
           FROM catalog_booking.booking_consumable_items
           WHERE booking_id = $1 AND is_restored = FALSE`,
          [bookingId]
        );
        for (const item of itemsRes.rows) {
          await client.query(
            `UPDATE catalog_booking.consumable_materials
             SET stock_quantity = stock_quantity + $1
             WHERE id = $2`,
            [item.quantity, item.consumable_id]
          );
          await client.query(
            `UPDATE catalog_booking.booking_consumable_items
             SET is_restored = TRUE
             WHERE id = $1`,
            [item.id]
          );
        }
      }

      await client.query("COMMIT");
      return updated;
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }
}