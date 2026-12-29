// database/entities/viewing/viewing.entity.ts
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Users } from '@database/entities';
import { Property } from '@entities/property/property.entity';
import { Booking } from '@entities/booking/booking.entity';
import type { WeeklyHours } from '../../../modules/viewings/viewing-rules';

const bigint = { to: (v: number) => v, from: (v: string | null) => (v == null ? 0 : Number(v)) };

/** A home's viewing fee and times, set by whoever shows it. */
@Entity('viewing_settings')
export class ViewingSettings {
  @PrimaryColumn('uuid')
  propertyId: string;

  @ManyToOne(() => Property, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'propertyId' })
  property: Property;

  /** 0, 200000, 300000 or 500000 kobo. */
  @Column({ type: 'bigint', default: 0, transformer: bigint })
  feeKobo: number;

  @Column({ type: 'timestamp', nullable: true })
  feeChangedAt: Date | null;

  @Column({ type: 'jsonb', default: () => `'[]'` })
  weeklyHours: WeeklyHours;

  @Column({ type: 'int', default: 60 })
  everyMinutes: number;

  @Column({ type: 'int', default: 1 })
  perSlot: number;

  @Column({ type: 'int', default: 12 })
  noticeHours: number;

  @Column({ type: 'int', default: 14 })
  daysAhead: number;

  @Column({ type: 'text', array: true, default: () => `'{}'` })
  blockedDates: string[];

  /** Why each blocked day is blocked. Tenants never see this. */
  @Column({ type: 'jsonb', default: () => `'{}'` })
  blockedWhy: Record<string, string>;

  @UpdateDateColumn()
  updatedAt: Date;
}

export enum ViewingStatus {
  /** Booked a paid time, Paystack not finished. */
  AWAITING_PAYMENT = 'awaiting_payment',
  /** Paid (or free); the host hasn't confirmed yet. */
  REQUESTED = 'requested',
  CONFIRMED = 'confirmed',
  /** The host marked it done without the code; the tenant has 24h to answer. */
  AWAITING_TENANT = 'awaiting_tenant',
  DONE = 'done',
  /** The host says the tenant didn't come; the tenant has 24h to dispute. */
  NO_SHOW = 'no_show',
  CANCELLED = 'cancelled',
}

export enum HostPayout {
  NONE = 'none',
  /** Earned once the visit is done. */
  PENDING = 'pending',
  /** The home is flagged; paid or refunded after the admin decides. */
  HELD = 'held',
  DUE = 'due',
  PAID = 'paid',
  /** The fee went back to the tenant. */
  REFUNDED = 'refunded',
}

@Entity('viewings')
@Index(['propertyId', 'startsAt'])
@Index(['tenantId'])
@Index(['hostUserId'])
export class Viewing {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  propertyId: string;

  @ManyToOne(() => Property, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'propertyId' })
  property: Property;

  /** The approved request this viewing belongs to. */
  @Column({ type: 'uuid' })
  bookingId: string;

  @ManyToOne(() => Booking, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'bookingId' })
  booking: Booking;

  @Column({ type: 'uuid' })
  tenantId: string;

  @ManyToOne(() => Users)
  @JoinColumn({ name: 'tenantId' })
  tenant: Users;

  /** Who shows the home: the agent looking after it, else the landlord. */
  @Column({ type: 'uuid' })
  hostUserId: string;

  @Column({ type: 'timestamp' })
  startsAt: Date;

  @Column({ type: 'enum', enum: ViewingStatus, default: ViewingStatus.AWAITING_PAYMENT })
  status: ViewingStatus;

  @Column({ type: 'bigint', default: 0, transformer: bigint })
  feeKobo: number;

  @Column({ type: 'bigint', default: 0, transformer: bigint })
  hostShareKobo: number;

  /** Only the tenant sees it. */
  @Column({ type: 'varchar', length: 4, select: false })
  checkinCode: string;

  @Column({ type: 'varchar', length: 100, nullable: true, unique: true })
  paymentReference: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  paystackTransactionId: string | null;

  @Column({ type: 'timestamp', nullable: true })
  paidAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  confirmedAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  checkedInAt: Date | null;

  @Column({ type: 'boolean', default: false })
  checkedInWithCode: boolean;

  /** Deadline for the tenant's answer (done without code, or no-show dispute). */
  @Column({ type: 'timestamp', nullable: true })
  tenantAnswerBy: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  cancelledAt: Date | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  cancelReason: string | null;

  /** Empty when TuCasa closed it: the home was rented, or nobody confirmed in time. */
  @Column({ type: 'varchar', length: 10, nullable: true })
  cancelledBy: 'tenant' | 'host' | null;

  /** "I'll come with my sister." Only the host sees it. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  tenantNote: string | null;

  @Column({ type: 'timestamp', nullable: true })
  refundedAt: Date | null;

  @Column({ type: 'enum', enum: HostPayout, default: HostPayout.NONE })
  hostPayout: HostPayout;

  @Column({ type: 'timestamp', nullable: true })
  hostPaidAt: Date | null;

  /** The host can't do `startsAt` and offers this instead. It isn't held: someone else can still book it. */
  @Column({ type: 'timestamp', nullable: true })
  suggestedStartsAt: Date | null;

  @Column({ type: 'varchar', length: 300, nullable: true })
  suggestionNote: string | null;

  @Column({ type: 'timestamp', nullable: true })
  suggestedAt: Date | null;

  /** Marked as missed, but the tenant says they were there. Staff decide. */
  @Column({ type: 'timestamp', nullable: true })
  disputedAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  disputeClosedAt: Date | null;

  /** Wrong check-in codes typed so far. */
  @Column({ type: 'int', default: 0 })
  wrongCodes: number;

  /** The rent payment this fee was last taken off, before that payment has gone through. */
  @Column({ type: 'uuid', nullable: true })
  creditHeldByPaymentId: string | null;

  /** Fee counted against a rent payment's service fee (no double use). */
  @Column({ type: 'uuid', nullable: true })
  creditUsedByPaymentId: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

export enum FlagReason {
  MANY_VIEWINGS = 'many_viewings',
  EXTRA_CHARGE = 'extra_charge',
  /** Staff took it down after a tenant said it wasn't as listed. */
  NOT_AS_LISTED = 'not_as_listed',
}

export enum FlagStatus {
  /** Payouts held, home still live. */
  OPEN = 'open',
  /** An admin took the home down to look into it. */
  UNDER_REVIEW = 'under_review',
  /** Back live, held payouts sent. */
  CLEARED = 'cleared',
  /** Kept down, tenants refunded. */
  UPHELD = 'upheld',
}

/** Something the landlord or agent told TuCasa about a flag. */
export interface FlagAnswer {
  userId: string;
  name: string;
  isAgent: boolean;
  text: string;
  at: string;
}

@Entity('property_flags')
@Index(['propertyId', 'status'])
export class PropertyFlag {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  propertyId: string;

  @ManyToOne(() => Property, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'propertyId' })
  property: Property;

  @Column({ type: 'enum', enum: FlagReason })
  reason: FlagReason;

  @Column({ type: 'uuid', nullable: true })
  viewingId: string | null;

  @Column({ type: 'enum', enum: FlagStatus, default: FlagStatus.OPEN })
  status: FlagStatus;

  /** Five working days from take-down. */
  @Column({ type: 'timestamp', nullable: true })
  decideBy: Date | null;

  @Column({ type: 'text', nullable: true })
  adminNote: string | null;

  /** When we said we'd ring the landlord, and when we did. */
  @Column({ type: 'timestamptz', nullable: true })
  callAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  calledAt: Date | null;

  /** Who at TuCasa is looking into it. */
  @Column({ type: 'uuid', nullable: true })
  staffId: string | null;

  @Column({ type: 'uuid', nullable: true })
  decidedBy: string | null;

  @Column({ type: 'jsonb', default: [] })
  answers: FlagAnswer[];

  /** The held payouts sent when it was cleared, or the fees given back when it was kept down. */
  @Column({ type: 'bigint', default: 0, transformer: { to: (v: number) => v, from: (v: string) => Number(v) } })
  settledKobo: number;

  @Column({ type: 'int', default: 0 })
  settledCount: number;

  /** The landlord or agent asked us to look again at a home that was kept down. */
  @Column({ type: 'timestamp', nullable: true })
  askedAgainAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  lookedAgainAt: Date | null;

  @Column({ type: 'timestamp', nullable: true })
  decidedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}
