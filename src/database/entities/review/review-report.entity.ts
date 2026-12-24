import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Review } from './review.entity';

export const REPORT_REASONS = ['rude', 'personal', 'wrong_home', 'not_real'] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_DECISIONS = ['removed', 'hidden', 'kept'] as const;
export type ReportDecision = (typeof REPORT_DECISIONS)[number];

/** A landlord says a review breaks the rules. Support decides; each review can be reported once. */
@Entity('review_reports')
@Index('IDX_review_reports_open', ['createdAt'], { where: '"decidedAt" IS NULL' })
export class ReviewReport {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  reviewId: string;

  @ManyToOne(() => Review, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'reviewId' })
  review?: Review;

  @Column('uuid')
  reportedBy: string;

  @Column({ type: 'varchar', length: 20 })
  reason: ReportReason;

  @Column({ type: 'varchar', length: 500, nullable: true })
  note: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  decision: ReportDecision | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  decidedBy: string | null;

  /** When Support warned the tenant about it. */
  @Column({ type: 'timestamptz', nullable: true })
  warnedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
