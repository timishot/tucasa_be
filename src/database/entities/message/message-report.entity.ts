import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { Message } from './message.entity';

export const REPORT_WHY = ['pay_outside', 'talk_outside', 'rude', 'not_real', 'other'] as const;
export type ReportWhy = (typeof REPORT_WHY)[number];
export type ReportDecision = 'removed' | 'warned' | 'closed' | 'suspend';

/** Someone told us a message in their chat is wrong. */
@Entity('message_reports')
@Unique(['messageId', 'reportedById'])
export class MessageReport {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  messageId: string;

  @ManyToOne(() => Message, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'messageId' })
  message?: Message;

  @Column({ type: 'uuid' })
  senderId: string;

  @Column({ type: 'uuid' })
  reportedById: string;

  @Column({ type: 'varchar', length: 24 })
  why: ReportWhy;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'varchar', length: 12, nullable: true })
  decision: ReportDecision | null;

  @Column({ type: 'uuid', nullable: true })
  decidedById: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  /** Support asked Ops to suspend the sender, or this was their second warning. */
  @Column({ type: 'timestamptz', nullable: true })
  opsAskedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  opsDecidedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  opsDecidedById: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}

@Entity('warnings')
@Index('IDX_warnings_user', ['userId'])
export class Warning {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'text' })
  text: string;

  @Column({ type: 'uuid', nullable: true })
  reportId: string | null;

  @Column({ type: 'uuid', nullable: true })
  propertyId: string | null;

  @Column({ type: 'uuid', nullable: true })
  byId: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
