import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Property } from '@entities/property/property.entity';
import type { Neighbour } from '@/modules/living/living-rules';

export const DAY_PARTS = ['morning', 'afternoon', 'late'] as const;
export type DayPart = (typeof DAY_PARTS)[number];

export const SHOWN_BY = ['landlord', 'agent', 'other'] as const;
export type ShownBy = (typeof SHOWN_BY)[number];

export enum SiteVisitStatus {
  /** The landlord asked for their own time; a City lead answers. */
  SUGGESTED = 'suggested',
  BOOKED = 'booked',
  ON_THE_WAY = 'on_the_way',
  STARTED = 'started',
  DONE = 'done',
  /** TuCasa came and couldn't get in. */
  MISSED = 'missed',
  CANCELLED = 'cancelled',
}

/** A home has at most one of these at a time. */
export const OPEN_VISIT = [SiteVisitStatus.SUGGESTED, SiteVisitStatus.BOOKED, SiteVisitStatus.ON_THE_WAY, SiteVisitStatus.STARTED];
/** Someone from TuCasa is busy then. */
export const TAKES_TIME = [SiteVisitStatus.BOOKED, SiteVisitStatus.ON_THE_WAY, SiteVisitStatus.STARTED];

export const CANCEL_REASONS = ['cant_be_there', 'not_ready', 'not_renting', 'other'] as const;
export type CancelReason = (typeof CANCEL_REASONS)[number] | 'nobody_free' | 'not_approved' | 'home_gone' | 'tucasa';

export const MISSED_REASONS = ['nobody_came', 'asked_to_move', 'wrong_address', 'not_safe'] as const;
export type MissedReason = (typeof MISSED_REASONS)[number];
export const CALLED = ['no_answer', 'answered', 'didnt_call'] as const;

export interface VisitCheck {
  key: string;
  label: string;
  ok: boolean;
  note?: string;
}

/** Someone from TuCasa seeing a home before it goes live. */
@Entity('site_visits')
@Index('IDX_site_visits_property', ['propertyId', 'createdAt'])
@Index('IDX_site_visits_staff', ['staffId', 'startsAt'])
@Index('IDX_site_visits_status', ['status', 'startsAt'])
export class SiteVisit {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  propertyId: string;

  @ManyToOne(() => Property, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'propertyId' })
  property?: Property;

  @Column({ type: 'varchar', length: 60 })
  zoneId: string;

  @Column({ type: 'varchar', length: 20 })
  status: SiteVisitStatus;

  /** check: look at a listing. listing: fill it in with the landlord, which takes longer. again: look at a live home once more. */
  @Column({ type: 'varchar', length: 10, default: 'check' })
  kind: 'check' | 'listing' | 'again';

  @Column({ type: 'timestamptz', nullable: true })
  startsAt: Date | null;

  @Column({ type: 'int', default: 30 })
  minutes: number;

  @Column({ type: 'uuid', nullable: true })
  staffId: string | null;

  /** When this person was given it. */
  @Column({ type: 'timestamptz', nullable: true })
  staffSince: Date | null;

  /** Who had it before, once someone else takes over at the same time. */
  @Column({ type: 'uuid', nullable: true })
  wasStaffId: string | null;

  /** They tapped "Got it", or a lead rang them and marked it. */
  @Column({ type: 'timestamptz', nullable: true })
  gotItAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  nudgedAt: Date | null;

  /** Its person is off and nobody else is free, so a lead has to move it. */
  @Column({ type: 'timestamptz', nullable: true })
  toMoveSince: Date | null;

  @Column({ type: 'uuid' })
  bookedById: string;

  @Column({ type: 'varchar', length: 10 })
  shownBy: ShownBy;

  /** Only when it's someone else. */
  @Column({ type: 'varchar', length: 120, nullable: true })
  showerName: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  showerPhone: string | null;

  @Column({ type: 'date', nullable: true })
  suggestedDay: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  suggestedPart: DayPart | null;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  /** Four digits TuCasa's person says at the gate. Made when they set off. */
  @Column({ type: 'varchar', length: 4, nullable: true })
  code: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  onTheWayAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  startedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  endedAt: Date | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  cancelReason: CancelReason | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  missedReason: MissedReason | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  missedCalled: (typeof CALLED)[number] | null;

  /** What they wrote about the home, or about not getting in. */
  @Column({ type: 'text', nullable: true })
  result: string | null;

  @Column({ type: 'jsonb', nullable: true })
  checks: VisitCheck[] | null;

  /** What someone who lives close by said. */
  @Column({ type: 'jsonb', nullable: true })
  neighbour: Neighbour | null;

  @Column({ type: 'jsonb', nullable: true })
  photos: { key: string; type: string }[] | null;

  /** Where the phone was, to back up what they wrote. */
  @Column({ type: 'double precision', nullable: true })
  seenLat: number | null;

  @Column({ type: 'double precision', nullable: true })
  seenLng: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  dayBeforeToldAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  hourBeforeToldAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
