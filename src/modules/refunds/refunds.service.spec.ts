import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { AllocationType, Payment, PaymentAllocation, PaymentStatus, Refund, RefundStatus } from '@entities/payments';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { RefundsService } from './refunds.service';

// Ada paid Bisi's flat; staff give the money back.
function make() {
  const pay: any = { id: 'pay-1', bookingId: 'b-1', reference: 'TC_1', status: PaymentStatus.SUCCESS, paystackReference: '99', amountKobo: 1000 };
  const b: any = { id: 'b-1', propertyId: 'p-1', status: BookingStatus.COMPLETED };
  const p: any = { id: 'p-1', status: PropertyStatus.RENTED };
  const refunds: any[] = [];
  const live = () => refunds.some((r) => [RefundStatus.PROCESSING, RefundStatus.SUCCESS].includes(r.status));
  const em: any = {
    findOne: async (e: any) => ({ ...(e === Payment ? pay : e === Booking ? b : p) }),
    findOneOrFail: async () => ({ ...pay }),
    find: async (e: any) => (e === PaymentAllocation ? [{ id: 'a-1', type: AllocationType.COMMISSION, amountKobo: 100 }] : []),
    exists: async (e: any, { where }: any) => e === Refund && !where.forCaution && live(),
    count: async () => 0,
    create: (_: any, x: any) => x,
    save: async (x: any) => (refunds.push(Object.assign(x, { id: `r-${refunds.length + 1}` })), x),
    update: async (e: any, _w: any, set: any) => void Object.assign(e === Payment ? pay : e === Booking ? b : p, set),
  };
  const refundRepo: any = {
    findOne: async () => refunds.at(-1) ?? null,
    findOneByOrFail: async ({ id }: any) => refunds.find((r) => r.id === id),
    update: async (where: any, set: any) => {
      const r = refunds.find((x) => x.id === (where.id ?? where));
      const hit = !where.status || r.status === where.status;
      if (hit) Object.assign(r, set);
      return { affected: hit ? 1 : 0 };
    },
  };
  const paymentRepo: any = { update: async (_: any, set: any) => Object.assign(pay, set) };
  let turn: Promise<unknown> = Promise.resolve();
  // One transaction at a time, as the lock on the payment makes them.
  const ds: any = { transaction: (work: any) => (turn = turn.catch(() => undefined).then(() => work(em))) };
  const seen: any[] = [];
  const paystack: any = { refund: jest.fn(async () => (seen.push({ payment: pay.status, booking: b.status }), { refundId: 'R1' })) };
  const payments: any = { reverseAllocationsIn: jest.fn(async () => []), reopenRenewalIn: jest.fn(), tellAgentsReversed: jest.fn() };
  const payouts: any = { assertNoTransferInFlight: jest.fn() };
  const svc = new RefundsService(paymentRepo, refundRepo, ds, paystack, payments, payouts, { refundSent: jest.fn() } as any);
  jest.spyOn(svc as any, 'settleRefundLedgerIn').mockResolvedValue(undefined);
  const refund = () => svc.refundPayment('pay-1', 'admin-1', { method: 'paystack', reason: 'Not as listed' } as any);
  return { pay, b, p, refunds, paystack, seen, payouts, refund };
}

describe('Staff giving a whole payment back', () => {
  it('closes everything on our side before Paystack is asked', async () => {
    const t = make();
    await t.refund();
    expect(t.seen).toEqual([{ payment: PaymentStatus.REVERSED, booking: BookingStatus.CANCELLED }]);
    expect(t.p.status).toBe(PropertyStatus.PUBLISHED);
    expect(t.refunds[0]).toMatchObject({ amountKobo: 1000, paystackRefundReference: 'R1' });
  });

  it('sends it once when two people press at the same time', async () => {
    const t = make();
    const both = await Promise.allSettled([t.refund(), t.refund()]);
    expect(both.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(t.paystack.refund).toHaveBeenCalledTimes(1);
  });

  it('moves nothing while a payout is on its way', async () => {
    const t = make();
    t.payouts.assertNoTransferInFlight.mockRejectedValue(new Error('on its way'));
    await expect(t.refund()).rejects.toThrow('on its way');
    expect(t.pay.status).toBe(PaymentStatus.SUCCESS);
    expect(t.paystack.refund).not.toHaveBeenCalled();
  });

  it('waits for staff when Paystack says no, and can be sent again', async () => {
    const t = make();
    t.paystack.refund.mockRejectedValueOnce(new Error('balance too low'));
    expect((await t.refund()).status).toBe(RefundStatus.FAILED);
    expect(t.pay.status).toBe(PaymentStatus.REQUIRES_REVIEW);
    expect((await t.refund()).status).toBe(RefundStatus.PROCESSING);
  });
});
