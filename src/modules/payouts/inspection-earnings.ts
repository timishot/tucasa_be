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

/** The host's 90% of each paid inspection they finished, newest first. */
export async function inspectionEarnings(ds: DataSource, hostUserId: string) {
  const viewings = await ds.getRepository(Viewing).find({
    where: { hostUserId, status: ViewingStatus.DONE, hostPayout: In([HostPayout.HELD, HostPayout.DUE, HostPayout.PAID]) },
    relations: ['tenant', 'property', 'property.media'],
    order: { startsAt: 'DESC' },
  });
  if (!viewings.length) return [];
  const payouts = await ds.getRepository(Payout).find({ where: { viewingId: In(viewings.map((v) => v.id)) }, order: { createdAt: 'DESC' } });
  const latest = new Map<string, Payout>();
  for (const p of payouts) if (!latest.has(p.viewingId!)) latest.set(p.viewingId!, p);
  return viewings.map((viewing) => {
    const payout = latest.get(viewing.id);
    const stage = STAGE[viewing.hostPayout]!;
    const failed = stage === 'available' && !!payout && [PayoutStatus.FAILED, PayoutStatus.REVERSED].includes(payout.status);
    return {
      viewing,
      stage,
      amountKobo: Number(viewing.hostShareKobo),
      releasedAt: stage === 'paid' ? (payout?.processedAt ?? null) : null,
      failure: failed ? bankProblem(payout.failureReason) : null,
      failedAt: failed ? payout.updatedAt : null,
    };
  });
}
