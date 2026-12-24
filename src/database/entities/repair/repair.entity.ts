import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, OneToMany, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Users } from '@database/entities/auth/user.entity';
import { Booking } from '@entities/booking/booking.entity';
import { Property } from '@entities/property/property.entity';

export const REPAIR_KINDS = ['water', 'power', 'doors', 'roof', 'toilet', 'other'] as const;
export type RepairKind = (typeof REPAIR_KINDS)[number];

/** fix: "I'll get it fixed". visit: "I need to see it first". refuse: "This isn't mine to fix". */
export const REPAIR_REPLIES = ['fix', 'visit', 'refuse'] as const;
export type RepairReply = (typeof REPAIR_REPLIES)[number];

export enum RepairStatus {
  OPEN = 'open',
  /** Marked as fixed; waiting for the tenant to confirm. */
  FIXED = 'fixed',
  CLOSED = 'closed',
}

/** Why TuCasa has to call. */
export type OpsReason = 'no_reply' | 'date_passed' | 'refused';
export type ClosedBecause = 'confirmed' | 'no_answer' | 'refused' | 'moved_out';

/** Something a tenant reported broken in the home they live in. TuCasa keeps the record; it doesn't pay or arrange. */
@Entity('repairs')
@Index('IDX_repairs_tenant', ['tenantId'])
@Index('IDX_repairs_property', ['propertyId'])
@Index('IDX_repairs_status_ops', ['status', 'opsSince'])
export class Repair {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  bookingId: string;

  @ManyToOne(() => Booking, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'bookingId' })
  booking?: Booking;

  @Column({ type: 'uuid' })
  propertyId: string;

  @ManyToOne(() => Property, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'propertyId' })
  property?: Property;

  @Column({ type: 'uuid' })
  tenantId: string;

  @ManyToOne(() => Users, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'tenantId' })
  tenant?: Users;

  @Column({ type: 'varchar', length: 20 })
  kind: RepairKind;

  @Column({ type: 'text' })
  details: string;

  @Column({ type: 'boolean' })
  urgent: boolean;

  @Column({ type: 'varchar', length: 20, default: RepairStatus.OPEN })
  status: RepairStatus;

  /** When the wait for a reply began; null once there is one. */
  @Column({ type: 'timestamptz', nullable: true })
  waitingSince: Date | null;

  /** Reminders sent during this wait. */
  @Column({ type: 'int', default: 0 })
  reminders: number;

  @Column({ type: 'varchar', length: 20, nullable: true })
  replyKind: RepairReply | null;

  /** fix: the end of the day it will be fixed by. visit: when they're coming. */
  @Column({ type: 'timestamptz', nullable: true })
  replyDate: Date | null;

  @Column({ type: 'text', nullable: true })
  replyMessage: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  repliedAt: Date | null;

  /** On the Ops list since; null when it isn't. */
  @Column({ type: 'timestamptz', nullable: true })
  opsSince: Date | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  opsReason: OpsReason | null;

  @Column({ type: 'timestamptz', nullable: true })
  fixedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  closedBecause: ClosedBecause | null;

  @OneToMany(() => RepairEvent, (e) => e.repair)
  events?: RepairEvent[];

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}

export type RepairEventKind = 'reported' | 'made_urgent' | 'reminded' | 'replied' | 'sent_to_ops' | 'called' | 'fixed' | 'reopened' | 'confirmed' | 'closed';

export interface RepairPhoto {
  key: string;
  type: string;
}

/** One thing that happened on a repair, in order. Never changed afterwards. */
@Entity('repair_events')
@Index('IDX_repair_events_repair', ['repairId', 'at'])
export class RepairEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  repairId: string;

  @ManyToOne(() => Repair, (r) => r.events, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'repairId' })
  repair?: Repair;

  @Column({ type: 'varchar', length: 20 })
  kind: RepairEventKind;

  /** Who did it; null when TuCasa's own timer did. */
  @Column({ type: 'uuid', nullable: true })
  actorId: string | null;

  @ManyToOne(() => Users, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'actorId' })
  actor?: Users | null;

  /** Who staff called. */
  @Column({ type: 'uuid', nullable: true })
  calledId: string | null;

  @ManyToOne(() => Users, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'calledId' })
  called?: Users | null;

  /** What they wrote. On a call it's for staff only. */
  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  replyKind: RepairReply | null;

  @Column({ type: 'timestamptz', nullable: true })
  date: Date | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  opsReason: OpsReason | null;

  @Column({ type: 'jsonb', default: () => "'[]'" })
  photos: RepairPhoto[];

  @Column({ type: 'timestamptz', default: () => 'clock_timestamp()' })
  at: Date;
}
