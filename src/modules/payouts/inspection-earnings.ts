import { DataSource, In } from 'typeorm';
import { HostPayout, Viewing, ViewingStatus } from '@database/entities/viewing/viewing.entity';
import { Payout, PayoutStatus } from '@entities/payments';
import type { ShareStage } from '@/common/utils/working-days';
import { bankProblem } from './bank-problem';

/** 'held': the home is being checked, so the money waits. */
export type InspectionStage = ShareStage | 'held';

const STAGE: Partial<Record<HostPayout, InspectionStage>> = {
  [HostPayout.HELD]: 'held',
  [HostPayout.DUE]: 'available',
  [HostPayout.PAID]: 'paid',
};

/** Money still to come first, then the newest sent. An inspection has no tenant's date to go by. */
export const newestMoneyFirst = (a: Dated, b: Dated) => when(b) - when(a);
const LAST = 8.64e15;
type Dated = { releasedAt: Date | null; paidByTenantAt: Date | null; kind: string };
const when = (i: Dated) => Number(i.paidByTenantAt ?? i.releasedAt ?? (i.kind === 'inspection' ? LAST : 0));

/**
 * The host's 90% of each paid inspection they finished. It says which home, never which
 * visit or tenant: a fee missing here would show who reported being asked for money.
 */
export async function inspectionEarnings(ds: DataSource, hostUserId: string) {
  const viewings = await ds.getRepository(Viewing).find({
    where: { hostUserId, status: ViewingStatus.DONE, hostPayout: In([HostPayout.HELD, HostPayout.DUE, HostPayout.PAID]) },
    relations: ['property', 'property.media'],
    order: { startsAt: 'DESC' },
  });
  if (!viewings.length) return [];
  const payouts = await ds.getRepository(Payout).find({ where: { viewingId: In(viewings.map((v) => v.id)) }, order: { createdAt: 'DESC' } });
  const latest = new Map<string, Payout>();
  for (const p of payouts) if (!latest.has(p.viewingId!)) latest.set(p.viewingId!, p);
  const rows = viewings.map((viewing) => {
    const payout = latest.get(viewing.id);
    const stage = STAGE[viewing.hostPayout]!;
    const failed = stage === 'available' && !!payout && [PayoutStatus.FAILED, PayoutStatus.REVERSED].includes(payout.status);
    return {
      propertyId: viewing.propertyId,
      property: viewing.property,
      stage,
      amountKobo: Number(viewing.hostShareKobo),
      releasedAt: stage === 'paid' ? (payout?.processedAt ?? null) : null,
      failure: failed ? bankProblem(payout.failureReason) : null,
      failedAt: failed ? payout.updatedAt : null,
    };
  });
  // Not in the order of the visits, which would give them away.
  rows.sort((a, b) => Number(b.releasedAt ?? 0) - Number(a.releasedAt ?? 0) || a.stage.localeCompare(b.stage) || a.propertyId.localeCompare(b.propertyId) || a.amountKobo - b.amountKobo);
  return rows.map((r, i) => ({ id: `inspection:${rows.length - i}`, ...r }));
}
