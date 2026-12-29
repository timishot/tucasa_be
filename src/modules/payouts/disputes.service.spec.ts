import { Payment, PaymentDispute } from '@entities/payments';
import { tellFinance } from '@/modules/staff/tell-staff';
import { DisputesService } from './disputes.service';

jest.mock('@/modules/staff/tell-staff', () => ({ tellFinance: jest.fn() }));
const told = tellFinance as jest.Mock;

// Ada's bank asks for the rent back.
function make({ sent = false } = {}) {
  const rows: any[] = [];
  const disputes = {
    createQueryBuilder: () => {
      let row: any;
      const q: any = { insert: () => q, values: (v: any) => ((row = v), q), orIgnore: () => q, returning: () => q };
      q.execute = async () => {
        if (rows.some((r) => r.paystackId === row.paystackId)) return { raw: [] };
        rows.push({ status: 'open', ...row });
        return { raw: [{ id: 'd-1' }] };
      };
      return q;
    },
    update: async (where: any, set: any) => {
      const hit = rows.filter((r) => r.paystackId === where.paystackId && r.status === where.status);
      hit.forEach((r) => Object.assign(r, set));
      return { affected: hit.length };
    },
  };
  const ds: any = {
    getRepository: (e: any) => (e === PaymentDispute ? disputes : { findOneBy: async (w: any) => (e === Payment && w.reference === 'TC_1' ? { id: 'pay-1', reference: 'TC_1' } : null) }),
    query: async () => [{ sent }],
  };
  return { svc: new DisputesService(ds, {} as any), rows };
}
const asked = { id: 7, refund_amount: 5000, resolution: null, dueAt: '2026-12-30T18:00:00.000Z', transaction: { id: 99, reference: 'TC_1' } };

describe('A tenant asking their bank for the money back', () => {
  beforeEach(() => told.mockClear());

  it('is kept once and Finance hears once, however often Paystack says it', async () => {
    const { svc, rows } = make();
    await svc.received(asked, false);
    await svc.received(asked, false);
    expect(rows).toEqual([expect.objectContaining({ paystackId: '7', paymentId: 'pay-1', status: 'open' })]);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it.each([['declined', 'won'], ['merchant-accepted', 'lost'], ['auto-accepted', 'lost'], [null, 'lost']])('ending as %s means %s', async (resolution, status) => {
    const { svc, rows } = make();
    await svc.received(asked, false);
    await svc.received({ ...asked, resolution }, true);
    expect(rows[0].status).toBe(status);
    expect(told).toHaveBeenCalledTimes(2);
  });

  it('stays closed when the first message arrives after the last', async () => {
    const { svc, rows } = make();
    await svc.received({ ...asked, resolution: 'declined' }, true);
    await svc.received(asked, false);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe('won');
  });

  it('says so when some of it was already paid out', async () => {
    await make({ sent: true }).svc.received(asked, false);
    expect(told.mock.calls[0][3].join(' ')).toContain('already been paid out');
  });

  it("ignores one for a payment that isn't ours", async () => {
    const { svc, rows } = make();
    await svc.received({ ...asked, transaction: { reference: 'other' } }, false);
    expect(rows).toHaveLength(0);
  });
});
