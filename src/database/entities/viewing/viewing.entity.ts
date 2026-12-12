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

  @Column({ type: 'timestamp', nullable: true })
  refundedAt: Date | null;

  @Column({ type: 'enum', enum: HostPayout, default: HostPayout.NONE })
  hostPayout: HostPayout;

  @Column({ type: 'timestamp', nullable: true })
  hostPaidAt: Date | null;

  /** The tenant reported being asked for money at the gate. */
  @Column({ type: 'text', nullable: true })
  extraChargeReport: string | null;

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

  @Column({ type: 'uuid', nullable: true })
  decidedBy: string | null;

  @Column({ type: 'timestamp', nullable: true })
  decidedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}
