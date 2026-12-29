// modules/booking/booking-rules.ts
/**
 * How a request to rent moves from one state to the next, as plain functions
 * so they can be tested without a database.
 */
import { Role } from '@/common/enums/role.enum';
import { BookingStatus } from '@entities/booking/booking.entity';

/** After a yes the tenant has this long to view and pay; first to pay wins. */
export const PAYMENT_WINDOW_DAYS = 7;
export const PAYMENT_WINDOW_MS = PAYMENT_WINDOW_DAYS * 24 * 60 * 60 * 1000;

/**
 * What a landlord, agent or admin may change by hand. "Completed" is missing
 * on purpose: only a confirmed payment completes a request, and only a refund
 * undoes a paid one.
 */
const ALLOWED: Partial<Record<BookingStatus, BookingStatus[]>> = {
  [BookingStatus.PENDING]: [
    BookingStatus.CONFIRMED,
    BookingStatus.REJECTED,
    BookingStatus.CANCELLED,
  ],
  [BookingStatus.CONFIRMED]: [BookingStatus.CANCELLED],
};

/** Why this change isn't allowed, in plain words, or null if it is. */
export function statusChangeProblem(
  from: BookingStatus,
  to: BookingStatus,
): string | null {
  if (ALLOWED[from]?.includes(to)) return null;
  if (from === BookingStatus.COMPLETED)
    return "The tenant has paid, so this can't be cancelled here. TuCasa has to refund the payment first.";
  if (to === BookingStatus.COMPLETED)
    return 'A request is completed only when the tenant pays through TuCasa.';
  if (from === to) return `This request is already ${from}.`;
  return `This request is ${from}, so it can't be changed to ${to}.`;
}

/**
 * Whether the landlord's yes still stood when the money was paid. A payment
 * made in time counts even if we hear about it after the hourly expiry ran.
 */
export function approvalCovers(
  booking: {
    status: BookingStatus;
    paymentWindowExpiresAt: Date | null;
    completedAt?: Date | null;
  },
  paidAt: Date,
): boolean {
  const until = booking.paymentWindowExpiresAt
    ? new Date(booking.paymentWindowExpiresAt)
    : null;
  if (booking.status === BookingStatus.CONFIRMED)
    return !until || paidAt <= until;
  // Expired before we heard, not because a paid tenancy came to its end.
  if (booking.status === BookingStatus.EXPIRED)
    return !booking.completedAt && !!until && paidAt <= until;
  return false;
}

/** What a tenant sent with a request is theirs and staff's. Whoever answers it sees it only until the request closes. */
export function seesDocuments(booking: { userId: string; status: BookingStatus; completedAt?: Date | null }, viewer?: { id: string; role?: string | null }): boolean {
  if (viewer && (viewer.role === Role.ADMIN || viewer.id === booking.userId)) return true;
  const unpaid = booking.status === BookingStatus.EXPIRED && !booking.completedAt;
  return !unpaid && booking.status !== BookingStatus.REJECTED && booking.status !== BookingStatus.CANCELLED;
}

/** A document in an answer. Only the tenant gets what to send it again with; everyone opens it with a short-lived link. */
export function documentFor<D extends { url: string }>(booking: { userId: string }, doc: D, viewer?: { id: string }): Omit<D, 'url'> & { url?: string } {
  if (viewer?.id === booking.userId) return doc;
  const { url: _url, ...rest } = doc;
  return rest;
}

/** Saved on every other request when someone pays for the home. */
export const RENTED_TO_ANOTHER = 'Property has been rented to another tenant';

export function newBookingReference(): string {
  const timestamp = Date.now().toString(36).toUpperCase();
  const random = Math.random().toString(36).substring(2, 8).toUpperCase();
  return `TUC-${timestamp}-${random}`;
}
