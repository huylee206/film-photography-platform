import crypto from "crypto";
import { BookingStateMachine, InvalidStateTransitionError } from "../domain/booking.state";
import { IPaymentStrategy } from "../domain/payment.strategy";
import { IEventPublisher } from "../events/redis-event.publisher";
import { BookingRepository } from "../repositories/booking.repository";
import { PaymentRecord, PaymentRepository } from "../repositories/payment.repository";
import { AuthUserPayload } from "../types/catalog.types";
import { AppError } from "./catalog.service";
import { ISessionProvisioner } from "./session.service";

export class PaymentService {
  constructor(
    private readonly paymentRepo: PaymentRepository,
    private readonly bookingRepo: BookingRepository,
    private readonly paymentStrategy: IPaymentStrategy,
    private readonly eventPublisher: IEventPublisher,
    private readonly sessionProvisioner?: ISessionProvisioner
  ) {}

  private formatPayment(p: PaymentRecord) {
    return {
      id: p.id,
      bookingId: p.booking_id,
      provider: p.provider,
      transactionRef: p.transaction_ref,
      amount: Number(p.amount),
      status: p.status,
      paidAt: p.paid_at,
      createdAt: p.created_at,
    };
  }

  async createPaymentUrl(actor: AuthUserPayload, bookingId: string, ipAddr: string) {
    const booking = await this.bookingRepo.findBookingById(bookingId);
    if (!booking) {
      throw new AppError(404, "Không tìm thấy đơn đặt chỗ cần thanh toán");
    }
    if (actor.role !== "ADMIN" && booking.customer_id !== actor.sub) {
      throw new AppError(403, "Bạn chỉ có quyền thanh toán cho đơn đặt chỗ của chính mình");
    }

    try {
      BookingStateMachine.assertTransition(booking.status, "CONFIRMED");
    } catch (err) {
      if (err instanceof InvalidStateTransitionError) {
        throw new AppError(400, err.message);
      }
      throw err;
    }

    const amount = Number(booking.total_amount);
    const transactionRef = `FPDP${Date.now()}${crypto.randomBytes(3).toString("hex").toUpperCase()}`;

    const payment = await this.paymentRepo.createPayment({
      bookingId: booking.id,
      provider: this.paymentStrategy.providerName,
      transactionRef,
      amount,
    });

    const paymentUrl = this.paymentStrategy.createPaymentUrl({
      bookingId: booking.id,
      transactionRef,
      amount,
      orderInfo: `Thanh toan don dat phong FPDP ${booking.id.slice(0, 8)}`,
      ipAddr,
    });

    return {
      strategy: this.paymentStrategy.providerName,
      payment: this.formatPayment(payment),
      paymentUrl,
    };
  }

  async processCallback(queryParams: Record<string, string>) {
    const verification = this.paymentStrategy.verifyCallback(queryParams);
    if (!verification.isValidSignature) {
      throw new AppError(400, "Chữ ký bảo mật VNPay (vnp_SecureHash) không hợp lệ");
    }

    const existing = await this.paymentRepo.findByTransactionRef(verification.transactionRef);
    if (!existing) {
      throw new AppError(404, `Không tìm thấy giao dịch mã ${verification.transactionRef}`);
    }

    if (existing.status === "SUCCEEDED") {
      return {
        alreadyProcessed: true,
        payment: this.formatPayment(existing),
        bookingStatus: "CONFIRMED",
        eventsPublished: [] as string[],
      };
    }

    if (Math.round(Number(existing.amount)) !== verification.amount) {
      throw new AppError(400, "Số tiền từ cổng VNPay không khớp với giá trị đơn đặt chỗ");
    }

    const booking = await this.bookingRepo.findBookingById(existing.booking_id);
    if (!booking) {
      throw new AppError(404, "Không tìm thấy đơn đặt chỗ tương ứng với giao dịch này");
    }

    if (verification.isSuccess) {
      try {
        BookingStateMachine.assertTransition(booking.status, "CONFIRMED");
      } catch (err) {
        if (err instanceof InvalidStateTransitionError) {
          throw new AppError(400, err.message);
        }
        throw err;
      }

      const { payment, bookingConfirmed } = await this.paymentRepo.finalizePaymentAndBooking({
        transactionRef: existing.transaction_ref,
        bookingId: booking.id,
        paymentStatus: "SUCCEEDED",
      });

      const eventsPublished: string[] = [];
      const eventPayload = {
        bookingId: booking.id,
        customerId: booking.customer_id,
        spaceId: booking.space_id,
        spaceName: booking.space_name,
        providerId: booking.space_provider_id,
        amount: Number(payment.amount),
        transactionRef: payment.transaction_ref,
        startTime: booking.start_time,
        endTime: booking.end_time,
      };

      const pubPayment = await this.eventPublisher.publish("payment.succeeded", eventPayload);
      if (pubPayment) eventsPublished.push("payment.succeeded");

      let qrToken: string | undefined;
      if (bookingConfirmed) {
        if (this.sessionProvisioner) {
          const createdSession = await this.sessionProvisioner.ensureSessionForBooking(booking.id);
          qrToken = createdSession.qrToken;
        }
        const pubBooking = await this.eventPublisher.publish("booking.confirmed", {
          ...eventPayload,
          qrToken,
        });
        if (pubBooking) eventsPublished.push("booking.confirmed");
      }

      return {
        alreadyProcessed: false,
        payment: this.formatPayment(payment),
        bookingStatus: bookingConfirmed ? "CONFIRMED" : booking.status,
        qrToken,
        eventsPublished,
      };
    }

    const { payment } = await this.paymentRepo.finalizePaymentAndBooking({
      transactionRef: existing.transaction_ref,
      bookingId: booking.id,
      paymentStatus: "FAILED",
    });

    return {
      alreadyProcessed: false,
      payment: this.formatPayment(payment),
      bookingStatus: booking.status,
      responseCode: verification.responseCode,
      eventsPublished: [] as string[],
    };
  }

  async listByBooking(actor: AuthUserPayload, bookingId: string) {
    const booking = await this.bookingRepo.findBookingById(bookingId);
    if (!booking) {
      throw new AppError(404, "Không tìm thấy đơn đặt chỗ");
    }
    const allowed =
      actor.role === "ADMIN" ||
      booking.customer_id === actor.sub ||
      booking.space_provider_id === actor.sub;
    if (!allowed) {
      throw new AppError(403, "Bạn không có quyền xem lịch sử thanh toán của đơn này");
    }

    const rows = await this.paymentRepo.findByBookingId(bookingId);
    return rows.map((r) => this.formatPayment(r));
  }

  async simulateSandboxCallback(
    actor: AuthUserPayload,
    transactionRef: string,
    responseCode = "00"
  ) {
    const existing = await this.paymentRepo.findByTransactionRef(transactionRef);
    if (!existing) {
      throw new AppError(404, `Không tìm thấy giao dịch mã ${transactionRef}`);
    }

    const booking = await this.bookingRepo.findBookingById(existing.booking_id);
    if (!booking) {
      throw new AppError(404, "Không tìm thấy đơn đặt chỗ tương ứng với giao dịch này");
    }

    if (actor.role !== "ADMIN" && booking.customer_id !== actor.sub) {
      throw new AppError(403, "Bạn chỉ có quyền xác nhận giao dịch của chính mình");
    }

    if (!this.paymentStrategy.buildSandboxCallbackParams) {
      throw new AppError(400, "Cổng thanh toán hiện tại không hỗ trợ giả lập Sandbox");
    }

    const signedParams = this.paymentStrategy.buildSandboxCallbackParams({
      transactionRef: existing.transaction_ref,
      amount: Number(existing.amount),
      responseCode,
    });

    return this.processCallback(signedParams);
  }
}