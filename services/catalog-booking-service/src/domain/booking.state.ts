export type BookingStatus =
  | "PENDING_PAYMENT"
  | "CONFIRMED"
  | "CHECKED_IN"
  | "COMPLETED"
  | "CANCELLED";

export class InvalidStateTransitionError extends Error {
  constructor(
    public readonly from: BookingStatus,
    public readonly to: BookingStatus,
    public readonly allowed: BookingStatus[]
  ) {
    const allowedText = allowed.length > 0 ? allowed.join(", ") : "không còn trạng thái hợp lệ nào";
    super(
      `Không thể chuyển trạng thái đơn từ ${from} sang ${to} (chỉ cho phép: ${allowedText})`
    );
  }
}

/**
 * State Pattern - Interface chung cho mọi trạng thái vòng đời Booking
 */
export interface IBookingState {
  readonly status: BookingStatus;
  getAllowedTransitions(): BookingStatus[];
  canTransitionTo(next: BookingStatus): boolean;
  assertTransition(next: BookingStatus): void;
}

abstract class BaseBookingState implements IBookingState {
  abstract readonly status: BookingStatus;
  abstract getAllowedTransitions(): BookingStatus[];

  canTransitionTo(next: BookingStatus): boolean {
    return this.getAllowedTransitions().includes(next);
  }

  assertTransition(next: BookingStatus): void {
    if (!this.canTransitionTo(next)) {
      throw new InvalidStateTransitionError(this.status, next, this.getAllowedTransitions());
    }
  }
}

export class PendingPaymentState extends BaseBookingState {
  readonly status: BookingStatus = "PENDING_PAYMENT";
  getAllowedTransitions(): BookingStatus[] {
    return ["CONFIRMED", "CANCELLED"];
  }
}

export class ConfirmedState extends BaseBookingState {
  readonly status: BookingStatus = "CONFIRMED";
  getAllowedTransitions(): BookingStatus[] {
    return ["CHECKED_IN", "CANCELLED"];
  }
}

export class CheckedInState extends BaseBookingState {
  readonly status: BookingStatus = "CHECKED_IN";
  getAllowedTransitions(): BookingStatus[] {
    return ["COMPLETED"];
  }
}

export class CompletedState extends BaseBookingState {
  readonly status: BookingStatus = "COMPLETED";
  getAllowedTransitions(): BookingStatus[] {
    return [];
  }
}

export class CancelledState extends BaseBookingState {
  readonly status: BookingStatus = "CANCELLED";
  getAllowedTransitions(): BookingStatus[] {
    return [];
  }
}

/**
 * Context & Factory cho State Pattern
 */
export class BookingStateMachine {
  private static readonly stateRegistry: Record<BookingStatus, IBookingState> = {
    PENDING_PAYMENT: new PendingPaymentState(),
    CONFIRMED: new ConfirmedState(),
    CHECKED_IN: new CheckedInState(),
    COMPLETED: new CompletedState(),
    CANCELLED: new CancelledState(),
  };

  static getState(status: BookingStatus): IBookingState {
    return this.stateRegistry[status];
  }

  static assertTransition(from: BookingStatus, to: BookingStatus): void {
    this.getState(from).assertTransition(to);
  }
}