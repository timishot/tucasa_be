import { Injectable } from '@nestjs/common';
import type { Approval, ApprovalDetail } from '@entities/staff/approval.entity';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { REFUND_LIMIT_KOBO } from '@/modules/approvals/approval-rules';
import { ApprovalsService } from '@/modules/approvals/approvals.service';
import type { LogEntry } from '@/modules/staff/staff.service';

export interface MoneyBack {
  kind: string;
  args: Record<string, any>;
  amountKobo: number;
  /** Already given back for this payment, so a big refund can't be split into small ones. */
  beforeKobo?: number;
  title: string;
  reason: string;
  detail: ApprovalDetail;
  itemType: LogEntry['itemType'];
  itemId: string;
  item: string;
  zoneId: string | null;
}

interface Doer {
  /** by: who decided. approvedBy: the second person, or the same one when it's small. */
  send(args: Record<string, any>, by: string, approvedBy: string): Promise<void>;
  waiting?(args: Record<string, any>, by: string): Promise<void>;
  drop?(args: Record<string, any>): Promise<void>;
}

/** Every refund staff send goes through here: small ones straight away, big ones once a second person agrees. */
@Injectable()
export class MoneyGateService {
  private readonly doers = new Map<string, Doer>();

  constructor(private readonly approvals: ApprovalsService) {
    approvals.handle('refund', {
      approve: (a, by) => this.doer(a).send(a.data.args, a.raisedById!, by.userId),
      drop: async (a) => this.doer(a).drop?.(a.data.args),
    });
  }

  handle(kind: string, doer: Doer) {
    this.doers.set(kind, doer);
  }

  private doer(a: Pick<Approval, 'data'>): Doer {
    return this.doers.get(a.data.kind)!;
  }

  async run(me: StaffMember, m: MoneyBack): Promise<'sent' | 'waiting'> {
    const doer = this.doers.get(m.kind)!;
    if (m.amountKobo + (m.beforeKobo ?? 0) <= REFUND_LIMIT_KOBO) {
      await doer.send(m.args, me.userId, me.userId);
      return 'sent';
    }
    await this.approvals.raise(me, {
      kind: 'refund',
      title: m.title,
      detail: m.detail,
      data: { kind: m.kind, args: m.args },
      reason: m.reason,
      amountKobo: m.amountKobo,
      itemType: m.itemType,
      itemId: m.itemId,
      item: m.item,
      zoneId: m.zoneId,
    });
    await doer.waiting?.(m.args, me.userId);
    return 'waiting';
  }
}
