import { HostPayout, ViewingStatus } from '@entities/viewing/viewing.entity';
import { newestMoneyFirst } from '@/modules/payouts/inspection-earnings';
import { ViewingsService } from './viewings.service';

// Two tenants saw the same home. One fee went back, one was paid out.
const visit = (id: string, more: object) => ({
  id, propertyId: 'p-1', hostUserId: 'host', status: ViewingStatus.DONE, startsAt: new Date('2026-06-01T10:00:00Z'), feeKobo: 200_000, hostShareKobo: 180_000,
  paidAt: new Date(), refundedAt: null, hostPayout: HostPayout.PAID, hostPaidAt: null, updatedAt: new Date(), paymentReference: id, paystackTransactionId: id,
  creditHeldByPaymentId: null, creditUsedByPaymentId: null, tenant: { id: `t-${id}`, name: 'Ada' }, ...more,
});

async function hosting(flags: object[] = []) {
  const rows = [visit('a', { hostPayout: HostPayout.REFUNDED, refundedAt: new Date() }), visit('b', { hostPaidAt: new Date() })];
  const svc = Object.assign(Object.create(ViewingsService.prototype), { viewings: { find: async () => rows }, flags: { find: async () => flags } }) as ViewingsService;
  return svc.hosting({ id: 'host' } as never);
}

describe('what a host sees of a visit', () => {
  it('looks the same whether or not the fee went back', async () => {
    const [back, paid] = (await hosting()).map(({ id: _i, tenant: _t, paidAt: _p, ...v }: any) => v);
    expect(back).toEqual(paid);
    expect(Object.keys(back)).not.toEqual(expect.arrayContaining(['refundedAt']));
    expect(Object.keys(back)).not.toEqual(expect.arrayContaining(['hostPayout']));
  });

  it('says when payouts for the home are on hold', async () => {
    expect((await hosting([{ propertyId: 'p-1' }])).every((v) => v.onHold)).toBe(true);
  });
});

it('puts money still to come first, then the newest', () => {
  const rows = [
    { kind: 'inspection', paidByTenantAt: null, releasedAt: new Date('2026-01-02') },
    { kind: 'rent', paidByTenantAt: new Date('2026-03-01'), releasedAt: null },
    { kind: 'inspection', paidByTenantAt: null, releasedAt: null },
    { kind: 'inspection', paidByTenantAt: null, releasedAt: null },
  ];
  expect(rows.sort(newestMoneyFirst).map((r) => +(r.paidByTenantAt ?? r.releasedAt ?? 0))).toEqual([0, 0, +new Date('2026-03-01'), +new Date('2026-01-02')]);
});
