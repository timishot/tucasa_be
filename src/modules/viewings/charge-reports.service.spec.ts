import { ChargeReportsService } from './charge-reports.service';
import { ChargeReport, ReportStatus } from '@entities/viewing/charge-report.entity';
import { HostPayout, Viewing } from '@entities/viewing/viewing.entity';

// Kemi paid ₦3,000 to see a room, and says the caretaker asked for money at the gate.
function make({ report = {}, viewing = {} }: { report?: any; viewing?: any } = {}) {
  const r: any = { id: 'r-1', viewingId: 'v-1', propertyId: 'p-1', status: ReportStatus.OPEN, calledAt: new Date(), talkedAt: new Date(), refundedKobo: 0, ...report };
  const v: any = { id: 'v-1', feeKobo: 300_000, paidAt: new Date(), refundedAt: null, creditUsedByPaymentId: null, paystackTransactionId: '77', hostPayout: HostPayout.HELD, ...viewing };
  const m: any = {
    findOne: async () => ({ ...r }),
    findOneOrFail: async () => ({ ...v }),
    save: async (entity: any, row: any) => Object.assign(entity === ChargeReport ? r : entity === Viewing ? v : {}, row),
  };
  const paystack: any = { refund: jest.fn(async () => ({ refundId: '1' })) };
  const news: any = { chargeReportDecided: jest.fn() };
  const hosts: any = { tellOwners: jest.fn(async () => undefined) };
  const svc = new ChargeReportsService({} as any, { transaction: (work: any) => work(m) } as any, {} as any, hosts, {} as any, {} as any, paystack, news);
  const decide = (step: 'confirm' | 'not_confirmed', answer?: string) => svc.step({ id: 'admin-1' } as any, 'r-1', { step, answer });
  return { r, v, paystack, news, hosts, decide };
}

describe('Deciding on an extra-charge report', () => {
  it('sends the inspection fee back and warns the landlord when confirmed', async () => {
    const t = make();
    await t.decide('confirm');
    expect(t.paystack.refund).toHaveBeenCalledTimes(1);
    expect(t.v).toMatchObject({ hostPayout: HostPayout.REFUNDED, refundedAt: expect.any(Date) });
    expect(t.r).toMatchObject({ status: ReportStatus.CONFIRMED, refundedKobo: 300_000, decidedBy: 'admin-1' });
    expect(t.hosts.tellOwners).toHaveBeenCalledTimes(1);
  });

  it('waits until staff have heard both sides', async () => {
    for (const report of [{ calledAt: null }, { talkedAt: null }]) {
      const t = make({ report });
      await expect(t.decide('confirm')).rejects.toThrow('before you decide');
      expect(t.paystack.refund).not.toHaveBeenCalled();
    }
  });

  it('never sends the same fee back twice', async () => {
    for (const viewing of [{ refundedAt: new Date() }, { creditUsedByPaymentId: 'pay-1' }, { feeKobo: 0 }]) {
      const t = make({ viewing });
      await t.decide('confirm');
      expect(t.paystack.refund).not.toHaveBeenCalled();
      expect(t.r).toMatchObject({ status: ReportStatus.CONFIRMED, refundedKobo: 0 });
    }
  });

  it('decides nothing when the refund fails', async () => {
    const t = make();
    t.paystack.refund.mockRejectedValue(new Error('busy'));
    await expect(t.decide('confirm')).rejects.toThrow('nothing was decided');
    expect(t.r.status).toBe(ReportStatus.OPEN);
    expect(t.news.chargeReportDecided).not.toHaveBeenCalled();
  });

  it('needs a reason for the tenant when it is not confirmed, and warns nobody', async () => {
    const t = make();
    await expect(t.decide('not_confirmed', ' ')).rejects.toThrow('Tell the tenant why');
    await t.decide('not_confirmed', 'The caretaker and agent both say nobody was asked for money.');
    expect(t.r.status).toBe(ReportStatus.NOT_CONFIRMED);
    expect(t.paystack.refund).not.toHaveBeenCalled();
    expect(t.hosts.tellOwners).not.toHaveBeenCalled();
  });
});
