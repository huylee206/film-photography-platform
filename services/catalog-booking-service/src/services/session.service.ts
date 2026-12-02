import crypto from "crypto";
import { BookingStateMachine, InvalidStateTransitionError } from "../domain/booking.state";
import { IEventPublisher } from "../events/redis-event.publisher";
import { BookingRepository } from "../repositories/booking.repository";
import {
  ServiceSessionRecord,
  SessionRepository,
  SessionWithBookingRecord,
} from "../repositories/session.repository";
import { AuthUserPayload } from "../types/catalog.types";
import { AppError } from "./catalog.service";

export interface ISessionProvisioner {
  ensureSessionForBooking(bookingId: string): Promise<{
    id: string;
    bookingId: string;
    qrToken: string;
  }>;
}

export class SessionService implements ISessionProvisioner {
  constructor(
    private readonly sessionRepo: SessionRepository,
    private readonly bookingRepo: BookingRepository,
    private readonly eventPublisher: IEventPublisher
  ) {}

  private generateQrToken(bookingId: string): string {
    const shortBooking = bookingId.replace(/-/g, "").slice(0, 8).toUpperCase();
    const randomPart = crypto.randomBytes(6).toString("hex").toUpperCase();
    return `FPDP-QR-${shortBooking}-${randomPart}`;
  }

  private formatSession(s: ServiceSessionRecord, bookingStatus?: string) {
    return {
      id: s.id,
      bookingId: s.booking_id,
      qrToken: s.qr_token,
      checkedInAt: s.checked_in_at,
      checkedOutAt: s.checked_out_at,
      staffNotes: s.staff_notes,
      bookingStatus,
      createdAt: s.created_at,
    };
  }

  private formatRichSession(s: SessionWithBookingRecord) {
    return {
      id: s.id,
      bookingId: s.booking_id,
      qrToken: s.qr_token,
      checkedInAt: s.checked_in_at,
      checkedOutAt: s.checked_out_at,
      staffNotes: s.staff_notes,
      bookingStatus: s.booking_status,
      customerId: s.customer_id,
      spaceId: s.space_id,
      spaceName: s.space_name,
      startTime: s.start_time,
      endTime: s.end_time,
      createdAt: s.created_at,
    };
  }

  /**
   * Tự sinh qr_token duy nhất ngay khi đơn chuyển sang CONFIRMED
   */
  async ensureSessionForBooking(bookingId: string) {
    const qrToken = this.generateQrToken(bookingId);
    const session = await this.sessionRepo.createIfNotExists(bookingId, qrToken);
    return this.formatSession(session);
  }

  async getSessionByBooking(actor: AuthUserPayload, bookingId: string) {
    const booking = await this.bookingRepo.findBookingById(bookingId);
    if (!booking) {
      throw new AppError(404, "Không tìm thấy đơn đặt chỗ");
    }

    const canAccess =
      actor.role === "ADMIN" ||
      booking.customer_id === actor.sub ||
      booking.space_provider_id === actor.sub;
    if (!canAccess) {
      throw new AppError(403, "Bạn không có quyền xem mã QR phiên sử dụng của đơn này");
    }

    if (booking.status === "PENDING_PAYMENT" || booking.status === "CANCELLED") {
      throw new AppError(
        400,
        `Đơn đặt chỗ đang ở trạng thái ${booking.status}, chỉ cấp mã QR sau khi đã xác nhận thanh toán (CONFIRMED)`
      );
    }

    let session = await this.sessionRepo.findByBookingId(booking.id);
    if (!session) {
      session = await this.sessionRepo.createIfNotExists(
        booking.id,
        this.generateQrToken(booking.id)
      );
    }

    return {
      ...this.formatSession(session, booking.status),
      spaceName: booking.space_name,
      startTime: booking.start_time,
      endTime: booking.end_time,
    };
  }

  async listSessions(actor: AuthUserPayload, scope?: string) {
    if (actor.role === "ADMIN" && scope === "all") {
      const rows = await this.sessionRepo.listSessions({});
      return rows.map((r) => this.formatRichSession(r));
    }
    if ((actor.role === "PROVIDER" || actor.role === "ADMIN") && scope === "provider") {
      const rows = await this.sessionRepo.listSessions({ providerId: actor.sub });
      return rows.map((r) => this.formatRichSession(r));
    }
    const rows = await this.sessionRepo.listSessions({ customerId: actor.sub });
    return rows.map((r) => this.formatRichSession(r));
  }

  private async resolveSessionAndBooking(
    actor: AuthUserPayload,
    input: { qrToken?: string; bookingId?: string }
  ) {
    let session: ServiceSessionRecord | null = null;
    if (input.qrToken) {
      session = await this.sessionRepo.findByQrToken(input.qrToken.trim());
    } else if (input.bookingId) {
      session = await this.sessionRepo.findByBookingId(input.bookingId);
    }

    if (!session) {
      throw new AppError(404, "Mã QR không hợp lệ hoặc không tìm thấy phiên sử dụng tương ứng");
    }

    const booking = await this.bookingRepo.findBookingById(session.booking_id);
    if (!booking) {
      throw new AppError(404, "Không tìm thấy đơn đặt chỗ gắn với phiên này");
    }

    if (actor.role !== "ADMIN" && booking.space_provider_id !== actor.sub) {
      throw new AppError(
        403,
        "Chỉ chủ không gian (PROVIDER sở hữu phòng) hoặc ADMIN mới được quét QR Check-in/Check-out"
      );
    }

    return { session, booking };
  }

  async checkIn(actor: AuthUserPayload, input: { qrToken?: string; bookingId?: string }) {
    const { session, booking } = await this.resolveSessionAndBooking(actor, input);

    try {
      BookingStateMachine.assertTransition(booking.status, "CHECKED_IN");
    } catch (err) {
      if (err instanceof InvalidStateTransitionError) {
        throw new AppError(400, err.message);
      }
      throw err;
    }

    const updated = await this.sessionRepo.checkInAtomic(session.id, booking.id);
    if (!updated) {
      throw new AppError(409, "Không thể Check-in do trạng thái đơn đã thay đổi");
    }

    const eventPublished = await this.eventPublisher.publish("session.checked_in", {
      sessionId: updated.id,
      bookingId: booking.id,
      customerId: booking.customer_id,
      spaceId: booking.space_id,
      spaceName: booking.space_name,
      providerId: booking.space_provider_id,
      checkedInAt: updated.checked_in_at,
    });

    return {
      session: this.formatSession(updated, "CHECKED_IN"),
      eventPublished,
    };
  }

  async checkOut(
    actor: AuthUserPayload,
    input: { qrToken?: string; bookingId?: string; staffNotes?: string }
  ) {
    const { session, booking } = await this.resolveSessionAndBooking(actor, input);

    try {
      BookingStateMachine.assertTransition(booking.status, "COMPLETED");
    } catch (err) {
      if (err instanceof InvalidStateTransitionError) {
        throw new AppError(400, err.message);
      }
      throw err;
    }

    const updated = await this.sessionRepo.checkOutAtomic(
      session.id,
      booking.id,
      input.staffNotes
    );
    if (!updated) {
      throw new AppError(409, "Không thể Check-out do trạng thái đơn đã thay đổi");
    }

    const eventsPublished: string[] = [];
    const payload = {
      sessionId: updated.id,
      bookingId: booking.id,
      customerId: booking.customer_id,
      spaceId: booking.space_id,
      spaceName: booking.space_name,
      providerId: booking.space_provider_id,
      totalAmount: Number(booking.total_amount),
      checkedInAt: updated.checked_in_at,
      checkedOutAt: updated.checked_out_at,
      staffNotes: updated.staff_notes,
    };

    if (await this.eventPublisher.publish("session.checked_out", payload)) {
      eventsPublished.push("session.checked_out");
    }
    if (await this.eventPublisher.publish("booking.completed", payload)) {
      eventsPublished.push("booking.completed");
    }

    return {
      session: this.formatSession(updated, "COMPLETED"),
      eventsPublished,
    };
  }
}