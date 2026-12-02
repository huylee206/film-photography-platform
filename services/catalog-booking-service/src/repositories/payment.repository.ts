import { pool } from "../config/db";

export interface PaymentRecord {
  id: string;
  booking_id: string;
  provider: string;
  transaction_ref: string;
  amount: string;
  status: string;
  paid_at: Date | null;
  created_at: Date;
}

export class PaymentRepository {
  async createPayment(params: {
    bookingId: string;
    provider: string;
    transactionRef: string;
    amount: number;
  }): Promise<PaymentRecord> {
    const res = await pool.query<PaymentRecord>(
      `INSERT INTO catalog_booking.payments (
         booking_id, provider, transaction_ref, amount, status
       )
       VALUES ($1, $2, $3, $4, 'PENDING')
       RETURNING id, booking_id, provider, transaction_ref, amount, status, paid_at, created_at`,
      [params.bookingId, params.provider, params.transactionRef, params.amount]
    );
    return res.rows[0];
  }

  async findByTransactionRef(transactionRef: string): Promise<PaymentRecord | null> {
    const res = await pool.query<PaymentRecord>(
      `SELECT id, booking_id, provider, transaction_ref, amount, status, paid_at, created_at
       FROM catalog_booking.payments
       WHERE transaction_ref = $1`,
      [transactionRef]
    );
    return res.rows[0] || null;
  }

  async findByBookingId(bookingId: string): Promise<PaymentRecord[]> {
    const res = await pool.query<PaymentRecord>(
      `SELECT id, booking_id, provider, transaction_ref, amount, status, paid_at, created_at
       FROM catalog_booking.payments
       WHERE booking_id = $1
       ORDER BY created_at DESC`,
      [bookingId]
    );
    return res.rows;
  }

  async finalizePaymentAndBooking(params: {
    transactionRef: string;
    bookingId: string;
    paymentStatus: "SUCCEEDED" | "FAILED";
  }): Promise<{ payment: PaymentRecord; bookingConfirmed: boolean }> {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      const isSucceeded = params.paymentStatus === "SUCCEEDED";
      const payRes = await client.query<PaymentRecord>(
        `UPDATE catalog_booking.payments
         SET status = $1,
             paid_at = CASE WHEN $3::boolean THEN NOW() ELSE paid_at END
         WHERE transaction_ref = $2
         RETURNING id, booking_id, provider, transaction_ref, amount, status, paid_at, created_at`,
        [params.paymentStatus, params.transactionRef, isSucceeded]
      );
      const payment = payRes.rows[0];

      let bookingConfirmed = false;
      if (isSucceeded) {
        const bookingRes = await client.query(
          `UPDATE catalog_booking.bookings
           SET status = 'CONFIRMED'
           WHERE id = $1 AND status = 'PENDING_PAYMENT'
           RETURNING id`,
          [params.bookingId]
        );
        bookingConfirmed = (bookingRes.rowCount || 0) > 0;
      }

      await client.query("COMMIT");
      return { payment, bookingConfirmed };
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }
}