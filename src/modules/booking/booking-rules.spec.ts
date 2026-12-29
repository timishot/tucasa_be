import * as rules from './booking-rules';
import { BookingStatus as S, BookingStatus } from '@entities/booking/booking.entity';
import { approvalCovers, statusChangeProblem } from './booking-rules';

describe('Changing a request by hand', () => {
  const allowed: [S, S][] = [
    [S.PENDING, S.CONFIRMED],
    [S.PENDING, S.REJECTED],
    [S.PENDING, S.CANCELLED],
    [S.CONFIRMED, S.CANCELLED],
  ];

  it('allows only a yes, a no, and cancelling before payment', () => {
    for (const from of Object.values(S)) {
      for (const to of Object.values(S)) {
        const ok = allowed.some(([a, b]) => a === from && b === to);
        expect([from, to, statusChangeProblem(from, to) === null]).toEqual([from, to, ok]);
      }
    }
  });

  it('says to refund when the tenant has already paid', () => {
    expect(statusChangeProblem(S.COMPLETED, S.CANCELLED)).toMatch(/refund the payment first/);
  });

  it('says only a payment completes a request', () => {
    expect(statusChangeProblem(S.CONFIRMED, S.COMPLETED)).toMatch(/only when the tenant pays/);
  });
});

describe('Whether the yes still stood when the money was paid', () => {
  const until = new Date('2026-12-20T12:00:00Z');
  const before = new Date('2026-12-20T11:59:00Z');
  const after = new Date('2026-12-20T12:01:00Z');
  const b = (status: S, completedAt: Date | null = null) => ({ status, paymentWindowExpiresAt: until, completedAt });

  it('counts a payment inside the 7 days and not one after', () => {
    expect(approvalCovers(b(S.CONFIRMED), before)).toBe(true);
    expect(approvalCovers(b(S.CONFIRMED), after)).toBe(false);
  });

  it('counts a payment made in time that we heard about after expiry', () => {
    expect(approvalCovers(b(S.EXPIRED), before)).toBe(true);
    expect(approvalCovers(b(S.EXPIRED), after)).toBe(false);
  });

  it('never counts one on a request that was cancelled, rejected, unanswered or whose lease ended', () => {
    for (const s of [S.CANCELLED, S.REJECTED, S.PENDING]) expect(approvalCovers(b(s), before)).toBe(false);
    expect(approvalCovers(b(S.EXPIRED, new Date()), before)).toBe(false);
  });
});

describe('seesDocuments', () => {
  const landlord = { id: 'landlord', role: 'landlord' };
  const of = (status: BookingStatus, completedAt: Date | null = null) => ({ userId: 'tenant', status, completedAt });

  it.each([BookingStatus.REJECTED, BookingStatus.CANCELLED, BookingStatus.EXPIRED])('hides them from whoever answers once it is %s', (status) => {
    expect(rules.seesDocuments(of(status), landlord)).toBe(false);
    expect(rules.seesDocuments(of(status))).toBe(false);
    expect(rules.seesDocuments(of(status), { id: 'tenant', role: 'tenant' })).toBe(true);
    expect(rules.seesDocuments(of(status), { id: 'staff', role: 'admin' })).toBe(true);
  });

  it('shows them while a request is open, and for someone who lived there', () => {
    for (const status of [BookingStatus.PENDING, BookingStatus.CONFIRMED, BookingStatus.COMPLETED]) expect(rules.seesDocuments(of(status), landlord)).toBe(true);
    expect(rules.seesDocuments(of(BookingStatus.EXPIRED, new Date()), landlord)).toBe(true);
  });
});

describe('A document in an answer', () => {
  const doc = { id: 'd', name: 'Proof of identity', url: 'private:documents/ana/1.jpg' };

  it('says where the file is kept only to the tenant who sent it', () => {
    expect(rules.documentFor({ userId: 'ana' }, doc, { id: 'ana' })).toEqual(doc);
    for (const viewer of [{ id: 'landlord' }, undefined]) expect(rules.documentFor({ userId: 'ana' }, doc, viewer)).toEqual({ id: 'd', name: 'Proof of identity' });
  });
});
