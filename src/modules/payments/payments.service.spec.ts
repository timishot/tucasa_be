import { PaymentsService } from './payments.service';
import { Payment, PaymentAllocation, PaymentEventSource, PaymentStatus, Refund } from '@entities/payments';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { FlagStatus, PropertyFlag } from '@entities/viewing/viewing.entity';

const DAY = 864e5;

// Ada asked to rent the flat in Yaba and the landlord said yes 2 days ago.
function make({ booking = {}, property = {}, payment = {}, paidAt = new Date(), meanwhile = {}, refunds = 0, suspended = false, flag = null, creditOk = true, result = 'success' }: any = {}) {
  const b: any = {
    id: 'b-ada',
    propertyId: 'p-yaba',
    status: BookingStatus.CONFIRMED,
    paymentWindowExpiresAt: new Date(Date.now() + 5 * DAY),
    completedAt: null,
    ...booking,
  };
  const p: any = { id: 'p-yaba', status: PropertyStatus.PUBLISHED, ...property };
  const pay: any = {
    id: 'pay-1',
    bookingId: b.id,
    tenantId: 'u-ada',
    reference: 'TC_1',
    status: PaymentStatus.PENDING,
    amountKobo: 1000,
    currency: 'NGN',
    ...payment,
  };
  const bookingUpdates: any[] = [];
  const em: any = {
    findOne: jest.fn(async (entity: any) => {
      if (entity === Booking) return b;
      if (entity === Property) return p;
      if (entity === Payment) return { ...pay };
      if (entity === Landlord) return { user: { banned: suspended } };
      return null;
    }),
    find: jest.fn(async (entity: any) => (entity === PropertyFlag && flag ? [{ propertyId: p.id, status: flag }] : [])),
    exists: jest.fn(async (entity: any) => entity === Refund && refunds > 0),
    save: jest.fn(async (x: any) => Object.assign(pay, x)),
    update: jest.fn(async (entity: any, _w: any, set: any) => {
      if (entity === Booking) Object.assign(b, set);
      if (entity === Property) Object.assign(p, set);
      if (entity === Payment) Object.assign(pay, set);
    }),
  };
  const ds: any = {
    transaction: async (cb: any) => cb(em),
    getRepository: () => ({
      findOne: async () => b,
      update: async (where: any, set: any) => bookingUpdates.push({ where, set }),
    }),
  };
  const paymentRepo: any = {
    findOne: async () => ({ ...pay }),
    update: async (where: any, set: any) => {
      const want = where.status?.value ?? [where.status ?? pay.status];
      if (want.includes(pay.status)) Object.assign(pay, set);
    },
  };
  const paystack: any = {
    verify: jest.fn(async () => {
      // What happened on our side while Paystack was answering.
      Object.assign(pay, meanwhile);
      return { status: result, transactionId: '99', amountKobo: 1000, currency: 'NGN', paidAt, channel: 'card', gatewayResponse: {} };
    }),
  };
  const viewings: any = {
    creditFor: async () => ({ creditKobo: 0, viewingIds: [] }),
    spendCredit: jest.fn(async () => creditOk),
    onRented: jest.fn(),
  };
  const news: any = { rented: jest.fn(), paidTooLate: jest.fn() };
  const agreements: any = { start: async () => null, sendCopies: jest.fn() };
  const svc = new PaymentsService(
    paymentRepo, {} as any, {} as any, {} as any, paystack, {} as any, ds, {} as any, {} as any, viewings, {} as any, news, {} as any, agreements, {} as any,
  );
  jest.spyOn(svc as any, 'recordPaymentEvent').mockResolvedValue(undefined);
  jest.spyOn(svc as any, 'writeLedgerEntries').mockResolvedValue(undefined);
  const verify = () => svc.verifyAndConfirm('TC_1', PaymentEventSource.CALLBACK);
  return { b, p, pay, paystack, bookingUpdates, verify, news };
}

describe('Rent paid at Paystack', () => {
  it('gives the tenant the home while the yes still stands', async () => {
    const t = make();
    expect((await t.verify()).status).toBe('success');
    expect(t.b.status).toBe(BookingStatus.COMPLETED);
    expect(t.p.status).toBe(PropertyStatus.RENTED);
  });

  it.each([BookingStatus.CANCELLED, BookingStatus.REJECTED])(
    'does not rent the home when the request was %s, and marks the money for refund',
    async (status) => {
      const t = make({ booking: { status } });
      expect(await t.verify()).toMatchObject({ status: 'lost_race', cause: 'approval_ended' });
      expect(t.p.status).toBe(PropertyStatus.PUBLISHED);
      expect(t.b.status).toBe(status);
      expect(t.pay.status).toBe(PaymentStatus.REQUIRES_REVIEW);
      expect(t.pay.paystackReference).toBe('99');
    },
  );

  it('does not accept money paid after the 7 days', async () => {
    const t = make({ booking: { paymentWindowExpiresAt: new Date(Date.now() - 60_000) } });
    expect(await t.verify()).toMatchObject({ cause: 'approval_ended' });
    expect(t.p.status).toBe(PropertyStatus.PUBLISHED);
  });

  it('accepts money paid in time that we hear about late', async () => {
    const t = make({
      booking: { status: BookingStatus.EXPIRED, paymentWindowExpiresAt: new Date(Date.now() - 60_000) },
      paidAt: new Date(Date.now() - 120_000),
    });
    expect((await t.verify()).status).toBe('success');
  });

  it('tells apart someone else renting it and the same tenant paying twice', async () => {
    const other = make({ property: { status: PropertyStatus.RENTED } });
    expect(await other.verify()).toMatchObject({ cause: 'rented' });
    const twice = make({ booking: { status: BookingStatus.COMPLETED }, property: { status: PropertyStatus.RENTED } });
    expect(await twice.verify()).toMatchObject({ cause: 'duplicate' });
    // Only an open request is closed, so the paid one is untouched.
    expect(twice.bookingUpdates[0].where.status.value).not.toContain(BookingStatus.COMPLETED);
  });

  it('never lets a refunded payment win the home again', async () => {
    const t = make({ payment: { status: PaymentStatus.REVERSED } });
    expect(await t.verify()).toMatchObject({ cause: 'refunded' });
    expect(t.paystack.verify).not.toHaveBeenCalled();
    expect(t.p.status).toBe(PropertyStatus.PUBLISHED);
  });

  it.each([
    ['refunded', { meanwhile: { status: PaymentStatus.REVERSED } }],
    ['being refunded', { payment: { status: PaymentStatus.REQUIRES_REVIEW }, refunds: 1 }],
  ])('leaves a payment alone that was %s while Paystack answered', async (_, more) => {
    const t = make(more);
    const before = t.pay.failureReason;
    expect(await t.verify()).toMatchObject({ cause: 'refunded' });
    expect(t.p.status).toBe(PropertyStatus.PUBLISHED);
    expect(t.pay.failureReason).toBe(before);
    expect(t.news.paidTooLate).not.toHaveBeenCalled();
  });

  it('does not write "failed" over a refund', async () => {
    const t = make({ result: 'failed', meanwhile: { status: PaymentStatus.REVERSED } });
    await t.verify();
    expect(t.pay.status).toBe(PaymentStatus.REVERSED);
  });

  it.each([
    ['taken down', { flag: FlagStatus.UNDER_REVIEW }],
    ["whose landlord is suspended", { suspended: true }],
  ])('does not rent out a home %s', async (_, more) => {
    const t = make(more);
    expect(await t.verify()).toMatchObject({ cause: 'taken_down' });
    expect(t.p.status).toBe(PropertyStatus.PUBLISHED);
    expect(t.pay.status).toBe(PaymentStatus.REQUIRES_REVIEW);
  });

  it('gives the money back, and keeps the yes, when an inspection fee it counted on is gone', async () => {
    const t = make({ creditOk: false });
    expect(await t.verify()).toMatchObject({ cause: 'offer_changed' });
    expect(t.pay.status).toBe(PaymentStatus.REQUIRES_REVIEW);
    expect(t.b.status).toBe(BookingStatus.CONFIRMED);
    expect(t.bookingUpdates).toHaveLength(0);
  });

  it('keeps how long the stay is from the day it was paid', async () => {
    const t = make({ property: { period: 24 } });
    await t.verify();
    expect(t.b.stayMonths).toBe(24);
  });
});
