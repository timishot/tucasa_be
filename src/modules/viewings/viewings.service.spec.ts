import { ViewingsService } from './viewings.service';
import { HostPayout, ViewingStatus } from '@entities/viewing/viewing.entity';

// Ada picked a ₦2,000 inspection time and opened the Paystack page.
function make(viewing: any = {}) {
  const v: any = {
    id: 'v-1',
    propertyId: 'p-1',
    status: ViewingStatus.AWAITING_PAYMENT,
    feeKobo: 200_000,
    startsAt: new Date(Date.now() + 3 * 864e5),
    paymentReference: 'TV_1',
    paystackTransactionId: null,
    paidAt: null,
    refundedAt: null,
    ...viewing,
  };
  const isNull = (x: any) => x?.type === 'isNull' || x?._type === 'isNull';
  const viewings: any = {
    findOne: async () => ({ ...v }),
    find: async ({ where }: any) => (where.status.value.includes(v.status) ? [{ ...v }] : []),
    findOneOrFail: async () => ({ ...v }),
    update: jest.fn(async (where: any, set: any) => {
      const hit = Object.entries(where).every(([k, want]) => (isNull(want) ? v[k] === null : v[k] === want));
      if (hit) Object.assign(v, set);
      return { affected: hit ? 1 : 0 };
    }),
  };
  const paystack: any = {
    verify: jest.fn(async () => ({ status: 'success', amountKobo: 200_000, transactionId: '77', paidAt: new Date() })),
    refund: jest.fn(async () => ({ refundId: 'r-1' })),
  };
  const news: any = { inspectionFeeBack: jest.fn(), newInspectionRequest: jest.fn() };
  const missed: any = { record: jest.fn(async () => undefined), recordDecided: jest.fn(async () => undefined) };
  const svc = new ViewingsService(
    viewings, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, paystack, {} as any, {} as any, {} as any, news, missed,
  );
  jest.spyOn(svc as any, 'checkFlag').mockResolvedValue(undefined);
  jest.spyOn(svc as any, 'notify').mockResolvedValue(undefined);
  jest.spyOn(svc, 'hostFor').mockResolvedValue({ userId: 'u-1', isAgent: false, email: 'host@example.test', name: null });
  return { svc, v, paystack, missed };
}

describe('Paying for an inspection', () => {
  it('books the time while it is still held', async () => {
    const { svc, v, paystack } = make();
    await svc.confirmPayment('TV_1');
    expect(v.status).toBe(ViewingStatus.REQUESTED);
    expect(paystack.refund).not.toHaveBeenCalled();
  });

  it('refunds once when the time was already let go', async () => {
    const { svc, v, paystack } = make({ status: ViewingStatus.CANCELLED });
    await Promise.all([svc.confirmPayment('TV_1'), svc.confirmPayment('TV_1')]);
    await svc.confirmPayment('TV_1');
    expect(paystack.refund).toHaveBeenCalledTimes(1);
    expect(v.status).toBe(ViewingStatus.CANCELLED);
    expect(v.refundedAt).toBeInstanceOf(Date);
    expect(v.hostPayout).toBe(HostPayout.REFUNDED);
  });

  it('keeps the transaction when Paystack refuses the refund, so it can be retried', async () => {
    const { svc, v, paystack } = make({ status: ViewingStatus.CANCELLED });
    paystack.refund.mockRejectedValueOnce(new Error('busy'));
    await svc.confirmPayment('TV_1');
    expect(v.paystackTransactionId).toBe('77');
    expect(v.paidAt).toBeNull();
    expect(v.refundedAt).toBeNull();
  });

  it('does not refund a paid visit the tenant cancelled too late', async () => {
    const { svc, paystack } = make({ status: ViewingStatus.CANCELLED, paidAt: new Date(), paystackTransactionId: '77' });
    await svc.confirmPayment('TV_1');
    expect(paystack.refund).not.toHaveBeenCalled();
  });
});

describe('When an approved request is cancelled', () => {
  const inHours = (h: number) => new Date(Date.now() + h * 3_600_000);
  const booked = { status: ViewingStatus.CONFIRMED, paidAt: new Date(), paystackTransactionId: '77' };

  it.each([
    ['landlord', 2, 1],
    ['landlord', 48, 1],
    ['tenant', 48, 1],
    ['tenant', 2, 0],
  ] as const)('%s cancels %i hours before the visit: %i refund', async (by, hours, refunds) => {
    const { svc, v, paystack } = make({ ...booked, startsAt: inHours(hours) });
    await svc.cancelForBooking('b-1', by);
    expect(v.status).toBe(ViewingStatus.CANCELLED);
    expect(paystack.refund).toHaveBeenCalledTimes(refunds);
    expect(!!v.refundedAt).toBe(!!refunds);
    expect(v.cancelledBy).toBe(by === 'tenant' ? 'tenant' : 'host');
  });

  it('still cancels when Paystack is down, and leaves the refund for the sweep', async () => {
    const { svc, v, paystack } = make(booked);
    paystack.refund.mockRejectedValueOnce(new Error('busy'));
    await svc.cancelForBooking('b-1', 'landlord');
    expect(v).toMatchObject({ status: ViewingStatus.CANCELLED, paidAt: null, refundedAt: null, paystackTransactionId: '77' });
  });

  it('leaves a visit that already happened alone', async () => {
    const { svc, v, paystack } = make({ ...booked, status: ViewingStatus.DONE });
    await svc.cancelForBooking('b-1', 'landlord');
    expect(v.status).toBe(ViewingStatus.DONE);
    expect(paystack.refund).not.toHaveBeenCalled();
  });
});

describe("When the landlord didn't come", () => {
  const ada: any = { id: 't-1' };
  const ago = (min: number) => new Date(Date.now() - min * 60_000);
  const booked = { status: ViewingStatus.CONFIRMED, tenantId: 't-1', paidAt: new Date(), paystackTransactionId: '77' };

  it('refunds once and asks the landlord, however often it is sent', async () => {
    const { svc, v, paystack, missed } = make({ ...booked, startsAt: ago(31) });
    const sent = await Promise.allSettled([svc.hostDidntCome(ada, 'v-1', 'I waited'), svc.hostDidntCome(ada, 'v-1', 'I waited')]);
    expect(sent.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(paystack.refund).toHaveBeenCalledTimes(1);
    expect(missed.record).toHaveBeenCalledTimes(1);
    expect(v).toMatchObject({ status: ViewingStatus.CANCELLED, cancelReason: "The host didn't come", hostPayout: HostPayout.REFUNDED });
  });

  it.each([
    ['less than 30 minutes in', { startsAt: ago(29) }],
    ['after checking in', { startsAt: ago(60), status: ViewingStatus.DONE }],
    ["on someone else's visit", { startsAt: ago(60), tenantId: 't-2' }],
  ])('says no %s', async (_, more) => {
    const { svc, paystack, missed } = make({ ...booked, ...more });
    await expect(svc.hostDidntCome(ada, 'v-1')).rejects.toThrow();
    expect(paystack.refund).not.toHaveBeenCalled();
    expect(missed.record).not.toHaveBeenCalled();
  });

  it('leaves the refund for later when Paystack is down', async () => {
    const { svc, v, paystack, missed } = make({ ...booked, startsAt: ago(60), confirmedAt: ago(600) });
    paystack.refund.mockRejectedValueOnce(new Error('busy'));
    await svc.hostDidntCome(ada, 'v-1');
    expect(missed.record).toHaveBeenCalledTimes(1);
    expect(v).toMatchObject({ status: ViewingStatus.CANCELLED, paidAt: null, refundedAt: null, paystackTransactionId: '77' });
  });

  it("doesn't refund a fee that already came off a service fee", async () => {
    const { svc, paystack } = make({ ...booked, startsAt: ago(60), creditUsedByPaymentId: 'pay-1' });
    await svc.hostDidntCome(ada, 'v-1');
    expect(paystack.refund).not.toHaveBeenCalled();
  });
});
