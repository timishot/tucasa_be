// database/entities/viewing/missed-visit.entity.ts
import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Users } from '@database/entities/auth/user.entity';
import { Viewing } from './viewing.entity';

/** What the landlord or agent says happened. */
export const HOST_ANSWERS = ['forgot_code', 'tenant_missing', 'couldnt_come'] as const;
export type HostAnswer = (typeof HOST_ANSWERS)[number];

export enum MissDecision {
  KEPT = 'kept',
  REMOVED = 'removed',
}

/**
 * A tenant says the landlord or agent showing the home didn't come. The tenant
 * is refunded straight away; the host has a day to say they were there.
 */
@Entity('missed_visits')
@Index('IDX_missed_visits_host', ['hostUserId', 'countedAt'])
export class MissedVisit {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  viewingId: string;

  @OneToOne(() => Viewing, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'viewingId' })
  viewing: Viewing;

  /** Kept here because a home can change hands to another agent later. */
  @Column({ type: 'uuid' })
  hostUserId: string;

  @ManyToOne(() => Users, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'hostUserId' })
  host?: Users;

  @Column({ type: 'varchar', length: 500, nullable: true })
  tenantNote: string | null;

  @Column({ type: 'timestamptz' })
  answerBy: Date;

  @Column({ type: 'varchar', length: 20, nullable: true })
  answer: HostAnswer | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  answerNote: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  answeredAt: Date | null;

  /** Staff only decide when the host says they were there. */
  @Column({ type: 'varchar', length: 10, nullable: true })
  decision: MissDecision | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  decidedBy: string | null;

  /** When it became certain, so it counts towards a pause. Empty while it can still be disputed. */
  @Column({ type: 'timestamptz', nullable: true })
  countedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}

/** Tenants can't book visits with this person until staff lift it. */
@Entity('visit_pauses')
@Index('UQ_visit_pauses_active', ['hostUserId'], { unique: true, where: '"liftedAt" IS NULL' })
export class VisitPause {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  hostUserId: string;

  @ManyToOne(() => Users, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'hostUserId' })
  host?: Users;

  @Column({ type: 'timestamptz', nullable: true })
  liftedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  liftedBy: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
