//
// import {
//   Entity,
//   PrimaryGeneratedColumn,
//   Column,
//   CreateDateColumn,
//   UpdateDateColumn,
//   ManyToOne,
//   OneToMany,
//   JoinColumn,
//   Index,
// } from 'typeorm';
//
// import { Property } from '../property/property.entity';
// import { Users } from '@database/entities';
//
// export enum BookingStatus {
//   PENDING = 'pending',
//   CONFIRMED = 'confirmed',
//   CANCELLED = 'cancelled',
//   COMPLETED = 'completed',
//   REJECTED = 'rejected',
//   EXPIRED = 'expired',
// }
//
// @Entity('bookings')
// @Index(['userId'])
// @Index(['propertyId'])
// @Index(['status'])
// @Index(['bookingReference'])
// export class Booking {
//   @PrimaryGeneratedColumn('uuid')
//   id: string;
//
//   @Column({ unique: true })
//   bookingReference: string;
//
//   @Column({ type: 'uuid' })
//   userId: string;
//
//   @ManyToOne(() => Users)
//   @JoinColumn({ name: 'userId' })
//   user: Users;
//
//   @Column({ type: 'uuid' })
//   propertyId: string;
//
//   @ManyToOne(() => Property, (property) => property.bookings)
//   @JoinColumn({ name: 'propertyId' })
//   property: Property;
//
//   @Column({ type: 'date' })
//   moveInDate: Date;
//
//   @Column({ type: 'int', default: 1 })
//   numberOfPeople: number;
//
//   @Column({
//     type: 'enum',
//     enum: BookingStatus,
//     default: BookingStatus.PENDING,
//   })
//   status: BookingStatus;
//
//   @Column({ type: 'text', nullable: true })
//   specialRequests: string;
//
//   @Column({ type: 'json', nullable: true })
//   documents: Array<{
//     id: string;
//     name: string;
//     type: string;
//     url: string;
//     uploadedAt: Date;
//   }>;
//
//
//   @OneToMany('Payment', 'booking')
//   payments: any[];
//
//   @Column({ type: 'timestamp', nullable: true })
//   confirmedAt: Date;
//
//   @Column({ type: 'uuid', nullable: true })
//   confirmedBy: string;
//
//   @Column({ type: 'timestamp', nullable: true })
//   cancelledAt: Date;
//
//   @Column({ type: 'text', nullable: true })
//   cancellationReason: string | null;
//
//   @CreateDateColumn()
//   createdAt: Date;
//
//   @Column({ type: 'timestamp', nullable: true })
//   completedAt: Date | null;
//
//   @UpdateDateColumn()
//   updatedAt: Date;
// }

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
  Index,
} from 'typeorm';

import { Property } from '../property/property.entity';
import { Users } from '@database/entities';

/** Reasons a landlord can give for undoing their agent's yes. */
export const PASS_REASONS = ['Too small', 'Too far', 'Price', 'Condition', 'Something else'] as const;

export const UNDO_REASONS = [
  'Home no longer available',
  'Planned repairs',
  'Different rental terms',
  'Documents not enough',
] as const;

export enum BookingStatus {
  PENDING = 'pending',
  CONFIRMED = 'confirmed',
  CANCELLED = 'cancelled',
  COMPLETED = 'completed',
  REJECTED = 'rejected',
  EXPIRED = 'expired',
}

/** Why a document was asked for again. */
export const ASK_AGAIN_WHY = ['blurry', 'wrong', 'pages_missing', 'out_of_date'] as const;
export type AskAgainWhy = (typeof ASK_AGAIN_WHY)[number];

/** Something the tenant sent with their request. */
export interface RequestDocument {
  id: string;
  name: string;
  type: string;
  url: string;
  uploadedAt: Date;
  /** The file itself. Missing on documents sent before we kept it. */
  file?: { name: string | null; type: string; bytes: number };
  /** Waiting for the tenant to send it again. */
  askedAgain?: { why: AskAgainWhy[]; note: string | null; at: string; byName: string | null } | null;
}

/** Something the tenant was asked for that didn't come with their request. */
export interface AskedDocument {
  id: string;
  name: string;
  type: string;
  note: string | null;
  at: string;
  byName: string | null;
}

export interface AgentCut {
  agentId: string;
  assignmentId: string;
  /** Percent of the rent. */
  commissionPct: number;
}

@Entity('bookings')
@Index(['userId'])
@Index(['propertyId'])
@Index(['status'])
@Index(['bookingReference'])
@Index(['paymentWindowExpiresAt'])
export class Booking {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  bookingReference: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => Users)
  @JoinColumn({ name: 'userId' })
  user: Users;

  @Column({ type: 'uuid' })
  propertyId: string;

  @ManyToOne(() => Property, (property) => property.bookings)
  @JoinColumn({ name: 'propertyId' })
  property: Property;

  @Column({ type: 'date' })
  moveInDate: Date;

  @Column({ type: 'int', default: 1 })
  numberOfPeople: number;

  @Column({
    type: 'enum',
    enum: BookingStatus,
    default: BookingStatus.PENDING,
  })
  status: BookingStatus;

  @Column({ type: 'text', nullable: true })
  specialRequests: string;

  @Column({ type: 'json', nullable: true })
  documents: RequestDocument[];

  /** Asked for, not sent yet. */
  @Column({ type: 'jsonb', default: [] })
  documentsAsked: AskedDocument[];

  @OneToMany('Payment', 'booking')
  payments: any[];

  @Column({ type: 'timestamp', nullable: true })
  confirmedAt: Date;

  @Column({ type: 'uuid', nullable: true })
  confirmedBy: string;

  @Column({ type: 'timestamp', nullable: true })
  cancelledAt: Date;

  @Column({ type: 'text', nullable: true })
  cancellationReason: string | null;


  /** TuCasa's service fee when they asked. It stays the same however long the yes takes. */
  @Column({ type: 'numeric', precision: 5, scale: 2, nullable: true, transformer: { to: (v?: number | null) => v, from: (v: string | null) => (v == null ? null : Number(v)) } })
  serviceFeePct: number | null;

  @Column({ type: 'timestamp', nullable: true })
  paymentWindowExpiresAt: Date | null;

  /** The landlord took back their agent's yes before the tenant paid. */
  @Column({ type: 'timestamp', nullable: true })
  undoneAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  undoneBy: string | null;

  /** Why the tenant passed after seeing it, one of PASS_REASONS. */
  @Column({ type: 'varchar', length: 60, nullable: true })
  passReason: string | null;

  /** One of UNDO_REASONS; the tenant never sees it. */
  @Column({ type: 'varchar', length: 60, nullable: true })
  undoReason: string | null;

  /** Optional note for the agent. */
  @Column({ type: 'text', nullable: true })
  undoNote: string | null;

  /** Naira for this paid year, kept from the day they paid. Empty on older bookings: the home's price then. */
  @Column({ type: 'int', nullable: true })
  agreedRent: number | null;

  /** How long this paid stay is, kept from the day they paid. Empty until then. */
  @Column({ type: 'int', nullable: true })
  stayMonths: number | null;

  /** The agent who said yes and their share then, so later changes don't touch it. Empty when no agent earns. */
  @Column({ type: 'jsonb', nullable: true })
  agentCut: AgentCut | null;

  /** Another year in the same home: the booking for the year before. */
  @Column({ type: 'uuid', nullable: true })
  renewedFromId: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @Column({ type: 'timestamp', nullable: true })
  completedAt: Date | null;

  @UpdateDateColumn()
  updatedAt: Date;
}
