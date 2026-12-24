import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Booking } from '@entities/booking/booking.entity';

export interface MoveOutPhoto {
  key: string;
  type: string;
}

/**
 * open: nobody has said how the home was left yet.
 * sent: the landlord wants to keep some of the caution fee and the tenant can disagree.
 * disputed: Support is deciding.
 */
export type MoveOutStatus = 'open' | 'sent' | 'disputed' | 'closed';

/** How it ended. no_check: nobody checked the home in time. no_answer: the tenant didn't disagree in time. */
export type MoveOutOutcome = 'fine' | 'no_check' | 'given_back' | 'accepted' | 'no_answer' | 'decided' | 'nothing_held';

/** One tenant leaving one home: their notice, the check of the home and what happens to the caution fee. */
@Entity('move_outs')
@Index(['bookingId'], { unique: true })
@Index(['status'])
export class MoveOut {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The last paid year. */
  @Column('uuid')
  bookingId: string;

  @ManyToOne(() => Booking, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'bookingId' })
  booking?: Booking;

  @Column({ type: 'varchar', length: 12, default: 'open' })
  status: MoveOutStatus;

  @Column({ type: 'varchar', length: 20, nullable: true })
  outcome: MoveOutOutcome | null;

  @Column({ type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  /** Empty when the year ended without the tenant telling us. */
  @Column({ type: 'timestamptz', nullable: true })
  noticeAt: Date | null;

  @Column({ type: 'date' })
  lastDay: string;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  why: string | null;

  /** The last reminder to check the home: 1 on their last day, 2 the day before time runs out. */
  @Column({ type: 'int', default: 0 })
  reminded: number;

  // ─── The agent, if the landlord asked them to look ───────

  /** Cleared when the landlord takes it back. */
  @Column({ type: 'uuid', nullable: true })
  agentUserId: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  agentReportedAt: Date | null;

  @Column({ type: 'varchar', length: 2000, nullable: true })
  agentFound: string | null;

  @Column({ type: 'bigint', nullable: true })
  agentCostKobo: string | null;

  // ─── The check ───────────────────────────────────────────

  @Column({ type: 'timestamptz', nullable: true })
  checkedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  checkedById: string | null;

  /** What TuCasa held when the home was checked. */
  @Column({ type: 'bigint', nullable: true })
  heldKobo: string | null;

  /** What the landlord asked to keep. */
  @Column({ type: 'bigint', nullable: true })
  keepKobo: string | null;

  @Column({ type: 'varchar', length: 2000, nullable: true })
  damage: string | null;

  /** The landlord's photos, or the agent's when they looked. */
  @Column({ type: 'jsonb', default: () => "'[]'" })
  photos: MoveOutPhoto[];

  /** The tenant can disagree until then. */
  @Column({ type: 'timestamptz', nullable: true })
  disagreeBy: Date | null;

  // ─── The tenant disagrees ────────────────────────────────

  @Column({ type: 'timestamptz', nullable: true })
  disputedAt: Date | null;

  @Column({ type: 'varchar', length: 2000, nullable: true })
  disputeText: string | null;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  disputePhotos: MoveOutPhoto[];

  @Column({ type: 'timestamptz', nullable: true })
  landlordReplyAt: Date | null;

  @Column({ type: 'varchar', length: 2000, nullable: true })
  landlordReply: string | null;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  landlordReplyPhotos: MoveOutPhoto[];

  @Column({ type: 'timestamptz', nullable: true })
  agentReplyAt: Date | null;

  @Column({ type: 'varchar', length: 2000, nullable: true })
  agentReply: string | null;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  agentReplyPhotos: MoveOutPhoto[];

  // ─── Support's decision ──────────────────────────────────

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  decidedById: string | null;

  @Column({ type: 'bigint', nullable: true })
  decidedKeepKobo: string | null;

  /** Both sides see it. */
  @Column({ type: 'varchar', length: 1000, nullable: true })
  decidedWhy: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
