import { ViewingFlagsService } from './viewing-flags.service';
import { ViewingHostsService } from './viewing-hosts.service';
import { ViewingMoneyService } from './viewing-money.service';
import { ViewingTimesService } from './viewing-times.service';
import { ViewingsService } from './viewings.service';
import { FlagStatus, HostPayout, ViewingStatus } from '@entities/viewing/viewing.entity';
import { PaymentStatus } from '@entities/payments';

// Ada picked a ₦2,000 inspection time and opened the Paystack page.
function make(viewing: any = {}, rent: any = null) {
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
    creditUsedByPaymentId: null,
    hostPayout: HostPayout.NONE,
    wrongCodes: 0,
    checkinCode: '4821',
    ...viewing,
  };
  const isNull = (x: any) => x?.type === 'isNull' || x?._type === 'isNull';
  const viewings: any = {
    findOne: async () => ({ ...v }),
    find: async ({ where }: any) => (Object.entries(where).every(([k, want]: any) => k === 'propertyId' || k === 'bookingId' || [want?.value ?? want].flat().includes(v[k])) ? [{ ...v }] : []),
    increment: jest.fn(async (where: any, column: string) => {
      const hit = v.status === where.status && v.wrongCodes < where.wrongCodes.value;
      if (hit) v[column]++;
      return { affected: hit ? 1 : 0 };
    }),
    findOneOrFail: async () => ({ ...v }),
    update: jest.fn(async (where: any, set: any) => {
      const hit = Object.entries(where).every(([k, want]) => (isNull(want) ? v[k] === null : Array.isArray((want as any)?.value) ? (want as any).value.includes(v[k]) : v[k] === want));
      if (hit) Object.assign(v, set);
      return { affected: hit ? 1 : 0 };
    }),
  };
  const paystack: any = {
    verify: jest.fn(async () => ({ status: 'success', amountKobo: 200_000, transactionId: '77', paidAt: new Date() })),
    refund: jest.fn(async () => ({ refundId: 'r-1' })),
  };
  const news: any = { inspectionFeeBack: jest.fn(), newInspectionRequest: jest.fn(), inspectionCancelledByHost: jest.fn() };
  const payments: any = { findOne: async () => rent, manager: { exists: async () => !!rent?.kept } };
  const missed: any = { record: jest.fn(async () => undefined), recordDecided: jest.fn(async () => undefined) };
  const none = {} as any;
  const flags: any = { find: async () => [] };
  const hosts = new ViewingHostsService(none, none, none);
  const money = new ViewingMoneyService(viewings, flags, payments, paystack, news);
  const flagged = new ViewingFlagsService(viewings, flags, none, payments, paystack, none, news, hosts, money);
  const times = new ViewingTimesService(viewings, none, none, none, missed, hosts);
  const svc = new ViewingsService(viewings, flags, none, none, none, paystack, none, none, news, missed, hosts, money, flagged, times);
  jest.spyOn(flagged, 'checkFlag').mockResolvedValue(undefined);
  jest.spyOn(hosts, 'notify').mockResolvedValue(undefined);
  jest.spyOn(hosts, 'hostFor').mockResolvedValue({ userId: 'u-1', isAgent: false, email: 'host@example.test', name: null });
  return { svc, hosts, money, flagged, v, paystack, missed };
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
    const { money, v, paystack } = make({ ...booked, startsAt: inHours(hours) });
    await money.cancelForBooking('b-1', by);
    expect(v.status).toBe(ViewingStatus.CANCELLED);
    expect(paystack.refund).toHaveBeenCalledTimes(refunds);
    expect(!!v.refundedAt).toBe(!!refunds);
    expect(v.cancelledBy).toBe(by === 'tenant' ? 'tenant' : 'host');
  });

  it('still cancels when Paystack is down, and leaves the refund for the sweep', async () => {
    const { money, v, paystack } = make(booked);
    paystack.refund.mockRejectedValueOnce(new Error('busy'));
    await money.cancelForBooking('b-1', 'landlord');
    expect(v).toMatchObject({ status: ViewingStatus.CANCELLED, paidAt: null, refundedAt: null, paystackTransactionId: '77' });
  });

  it('leaves a visit that already happened alone', async () => {
    const { money, v, paystack } = make({ ...booked, status: ViewingStatus.DONE });
    await money.cancelForBooking('b-1', 'landlord');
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

describe('An inspection fee already taken off a rent payment', () => {
  const tunde: any = { id: 'u-1', role: 'landlord' };
  const spent = { status: ViewingStatus.CONFIRMED, hostUserId: 'u-1', paidAt: new Date(), paystackTransactionId: '77', creditUsedByPaymentId: 'pay-1' };
  const paid = { id: 'pay-1', status: PaymentStatus.SUCCESS };

  it('is not sent back when the host cancels, TuCasa closes it or the home is kept down', async () => {
    const host = make(spent, paid);
    await host.svc.hostCancel(tunde, 'v-1');
    const closed = make(spent, paid);
    await closed.money.cancelForBooking('b-1', 'landlord');
    const held = make({ ...spent, status: ViewingStatus.DONE, hostPayout: HostPayout.HELD }, paid);
    await (held.flagged as any).giveHeldFeesBack({ propertyId: 'p-1', settledCount: 0, settledKobo: 0 });
    for (const t of [host, closed, held]) {
      expect(t.paystack.refund).not.toHaveBeenCalled();
      expect(t.v.refundedAt).toBeNull();
    }
    expect(host.v.status).toBe(ViewingStatus.CANCELLED);
  });

  it('is sent back once the whole rent payment was, unless TuCasa kept its fee', async () => {
    const whole = make(spent, { ...paid, status: PaymentStatus.REVERSED });
    await whole.svc.hostCancel(tunde, 'v-1');
    expect(whole.paystack.refund).toHaveBeenCalledTimes(1);
    const kept = make(spent, { ...paid, status: PaymentStatus.REVERSED, kept: true });
    await kept.svc.hostCancel(tunde, 'v-1');
    expect(kept.paystack.refund).not.toHaveBeenCalled();
  });

  it('goes back once however many times cancel is pressed', async () => {
    const t = make({ ...spent, creditUsedByPaymentId: null });
    await Promise.allSettled([t.svc.hostCancel(tunde, 'v-1'), t.svc.hostCancel(tunde, 'v-1')]);
    expect(t.paystack.refund).toHaveBeenCalledTimes(1);
  });

  it('no longer covers a rent payment once it has gone back', async () => {
    const { money } = make();
    const em = (rows: any[]) => ({ find: async () => rows, update: jest.fn() }) as any;
    const payment = { id: 'pay-1', creditKobo: 200_000 };
    expect(await money.spendCredit(em([]), payment)).toBe(false);
    const ok = em([{ id: 'v-1', feeKobo: 200_000 }]);
    expect(await money.spendCredit(ok, payment)).toBe(true);
    expect(ok.update).toHaveBeenCalledTimes(1);
    expect(await money.spendCredit(em([]), { id: 'pay-2', creditKobo: 0 })).toBe(true);
  });
});

describe('Typing the check-in code', () => {
  const tunde: any = { id: 'u-1', role: 'landlord' };
  const now = { status: ViewingStatus.CONFIRMED, hostUserId: 'u-1', startsAt: new Date(), paidAt: new Date() };

  it('stops after 5 wrong ones, even all at once, and then the right one too', async () => {
    const { svc, money, v } = make(now);
    jest.spyOn(money, 'openFlag').mockResolvedValue(null);
    const tries = await Promise.allSettled(Array.from({ length: 12 }, (_, i) => svc.checkIn(tunde, 'v-1', { code: String(i).padStart(4, '0') })));
    const codes = tries.map((r: any) => r.reason.getResponse().code);
    expect(codes.filter((c) => c === 'WRONG_CODE')).toHaveLength(5);
    await expect(svc.checkIn(tunde, 'v-1', { code: '4821' })).rejects.toThrow('too many wrong codes');
    expect(v.status).toBe(ViewingStatus.CONFIRMED);
  });

  it('checks them in and the host earns the fee', async () => {
    const { svc, money, v } = make(now);
    jest.spyOn(money, 'openFlag').mockResolvedValue(null);
    await svc.checkIn(tunde, 'v-1', { code: '4821' });
    expect(v).toMatchObject({ status: ViewingStatus.DONE, hostPayout: HostPayout.DUE });
  });
});

describe('Putting a home back up', () => {
  function staff(status: FlagStatus, others: FlagStatus[] = []) {
    const property: any = { id: 'p-1', status: 'inactive' };
    const all: any[] = [{ id: 'f-0', propertyId: 'p-1', status, property, askedAgainAt: new Date(), lookedAgainAt: null, answers: [] }, ...others.map((s, i) => ({ id: `f-${i + 1}`, propertyId: 'p-1', status: s }))];
    const flags: any = {
      findOne: async () => all[0],
      update: async (where: any, set: any) => void all.filter((f) => f.status === where.status).forEach((f) => Object.assign(f, set)),
      save: async (f: any) => f,
      manager: { existsBy: async () => false, find: async (_: any, { where }: any) => all.filter((f) => where.status.value.includes(f.status)) },
    };
    const properties: any = { save: async () => property, update: async (_: any, set: any) => Object.assign(property, set) };
    const { flagged, hosts } = make({ hostPayout: HostPayout.NONE });
    Object.assign(flagged as any, { flags, properties });
    jest.spyOn(hosts, 'tellOwners').mockResolvedValue(undefined);
    return { property, all, restore: () => flagged.adminDecide({ id: 's-1' } as any, 'f-0', { action: 'restore' } as any) };
  }

  it('after a review also ends an older decision to keep it down', async () => {
    const { property, all, restore } = staff(FlagStatus.UNDER_REVIEW, [FlagStatus.UPHELD]);
    await restore();
    expect(property.status).toBe('published');
    expect(all.map((f) => f.status)).toEqual([FlagStatus.CLEARED, FlagStatus.CLEARED]);
  });

  it('does not happen because a newer report came to nothing', async () => {
    const { property, all, restore } = staff(FlagStatus.OPEN, [FlagStatus.UPHELD]);
    await restore();
    expect(property.status).toBe('inactive');
    expect(all[1].status).toBe(FlagStatus.UPHELD);
  });

  it('after a second look waits for anything else that keeps it down', async () => {
    const a = staff(FlagStatus.UPHELD, [FlagStatus.UNDER_REVIEW]);
    await a.restore();
    expect(a.property.status).toBe('inactive');
    const b = staff(FlagStatus.UPHELD);
    await b.restore();
    expect(b.property.status).toBe('published');
  });
});
