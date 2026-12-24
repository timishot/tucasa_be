import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

export const APPROVAL_KINDS = ['refund', 'payouts', 'bank_account', 'fee', 'access', 'own_rate', 'removal', 'settlement'] as const;
export type ApprovalKind = (typeof APPROVAL_KINDS)[number];
export type ApprovalStatus = 'waiting' | 'approved' | 'sent_back' | 'taken_back';

export interface ApprovalDetail {
  /** What the approver reads: "Money", then "Refund" and "₦3,260,000, in full". */
  groups: { title: string; rows: [string, string][] }[];
  /** What approving does, for the question before they say yes. */
  approve: { title: string; text: string; action: string };
  back: { title: string; text: string };
  /** What happens until then, for whoever asked. */
  meanwhile: string;
  /** Said once it's approved. */
  done: string;
  /** The page it's about, on the staff site. */
  href?: string;
}

/** Something that needs a second person at TuCasa. Whoever asked can never approve it. */
@Entity('approvals')
export class Approval {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 20 })
  kind: ApprovalKind;

  @Column({ type: 'varchar', length: 200 })
  title: string;

  @Column({ type: 'jsonb', default: {} })
  detail: ApprovalDetail;

  /** What's needed to carry it out. Never sent to the website. */
  @Column({ type: 'jsonb', default: {} })
  data: Record<string, any>;

  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column({ type: 'bigint', nullable: true })
  amountKobo: string | null;

  @Column({ type: 'varchar', length: 20 })
  itemType: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  itemId: string | null;

  @Column({ type: 'varchar', length: 60, nullable: true })
  zoneId: string | null;

  @Column({ type: 'varchar', length: 12, default: 'waiting' })
  status: ApprovalStatus;

  /** Empty when TuCasa asked by itself, such as the daily payouts. */
  @Column({ type: 'uuid', nullable: true })
  raisedById: string | null;

  @Column({ type: 'uuid', nullable: true })
  decidedById: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
