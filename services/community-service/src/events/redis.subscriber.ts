import { createClient } from "redis";
import { pool } from "../config/db";

interface BookingEventPayload {
  bookingId: string;
  customerId: string;
  providerId?: string;
  spaceId: string;
  spaceName?: string;
  amount?: number;
  totalAmount?: number;
  occurredAt?: string;
}

interface EventEnvelope {
  event?: string;
  source?: string;
  publishedAt?: string;
  data?: BookingEventPayload;
}

function unwrapEvent(rawMessage: string): {
  payload: BookingEventPayload;
  publishedAt: string | null;
} {
  const parsed = JSON.parse(rawMessage) as EventEnvelope & BookingEventPayload;
  const payload = parsed.data ?? parsed;
  const publishedAt = payload.occurredAt ?? parsed.publishedAt ?? null;
  return { payload, publishedAt };
}

export async function startRedisSubscriber(): Promise<void> {
  const redisUrl = process.env.REDIS_URL || "redis://redis:6379";
  const subscriber = createClient({ url: redisUrl });

  subscriber.on("error", (err) => {
    console.warn("[community-service][redis] Connection warning:", err.message);
  });

  try {
    await subscriber.connect();
    console.log("[community-service][redis] Subscribed to SOA booking events");

    await subscriber.subscribe("booking.confirmed", async (rawMessage) => {
      try {
        const { payload: event, publishedAt } = unwrapEvent(rawMessage);
        if (!event.customerId || !event.bookingId) return;

        await pool.query(
          `INSERT INTO community.notifications (user_id, title, message, event_type, reference_id)
           VALUES ($1, $2, $3, 'BOOKING_CONFIRMED', $4)`,
          [
            event.customerId,
            "Đặt lịch thành công",
            `Đơn đặt không gian ${event.spaceName || event.spaceId} đã được xác nhận.`,
            event.bookingId,
          ]
        );

        const revenueAmount = Number(event.totalAmount ?? event.amount ?? 0);
        if (revenueAmount > 0 && event.spaceId) {
          await pool.query(
            `INSERT INTO community.revenue_ledger (booking_id, provider_id, space_id, amount, recorded_at)
             VALUES ($1, $2, $3, $4, COALESCE($5::timestamptz, NOW()))
             ON CONFLICT (booking_id) DO NOTHING`,
            [
              event.bookingId,
              event.providerId || "00000000-0000-0000-0000-000000000002",
              event.spaceId,
              revenueAmount,
              publishedAt,
            ]
          );
        }
      } catch (err) {
        console.error("[community-service][redis] Error handling booking.confirmed:", err);
      }
    });

    const handleCompleted = async (rawMessage: string) => {
      try {
        const { payload: event } = unwrapEvent(rawMessage);
        if (!event.customerId || !event.bookingId) return;

        await pool.query(
          `INSERT INTO community.notifications (user_id, title, message, event_type, reference_id)
           VALUES ($1, $2, $3, 'REVIEW_INVITATION', $4)`,
          [
            event.customerId,
            "Chia sẻ trải nghiệm phòng tối của bạn",
            "Phiên sử dụng đã hoàn tất. Hãy để lại đánh giá sao cho Lab nhé!",
            event.bookingId,
          ]
        );
      } catch (err) {
        console.error("[community-service][redis] Error handling booking.completed:", err);
      }
    };

    await subscriber.subscribe("booking.completed", handleCompleted);
    await subscriber.subscribe("session.completed", handleCompleted);
  } catch (err) {
    console.warn(
      "[community-service][redis] Subscriber running in offline mode:",
      (err as Error).message
    );
  }
}