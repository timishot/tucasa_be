import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Booking } from '@entities/booking/booking.entity';

/** Why a landlord isn't offering another year. */
export const NOT_RENEWING = ['live_in', 'selling', 'repairs', 'other'] as const;
export type NotRenewingWhy = (typeof NOT_RENEWING)[number];

/**
 * waiting: the year is ending and the landlord hasn't said anything.
 * price_asked: the tenant asked for a different price and waits for an answer.
 * leaving: the tenant told us they're moving out.
 * renewed: paid. The new year is its own booking, `newBookingId`.
 */
export type RenewalStatus = 'waiting' | 'offered' | 'price_asked' | 'not_renewed' | 'leaving' | 'renewed';

/** What happens at the end of one paid year: `bookingId` is the year that is ending. */
@Entity('renewals')
@Index(['bookingId'], { unique: true })
@Index(['newBookingId'])
export class Renewal {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  bookingId: string;

  @ManyToOne(() => Booking, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'bookingId' })
  booking?: Booking;

  @Column({ type: 'varchar', length: 20, default: 'waiting' })
  status: RenewalStatus;

  /** Naira for the new year. Changes when the landlord takes the tenant's price. */
  @Column({ type: 'int', nullable: true })
  rent: number | null;

  /** Why the rent changed. The tenant sees it. */
  @Column({ type: 'varchar', length: 500, nullable: true })
  reason: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  offeredAt: Date | null;

  /** The tenant keeps the home by paying before this. */
  @Column({ type: 'timestamptz', nullable: true })
  payBy: Date | null;

  /** The one price the tenant may ask for, and what the landlord offered then. */
  @Column({ type: 'int', nullable: true })
  askedRent: number | null;

  @Column({ type: 'int', nullable: true })
  askedAgainst: number | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  askedNote: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  askedAt: Date | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  askedAnswer: 'accepted' | 'kept' | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  notRenewingWhy: NotRenewingWhy | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  notRenewingNote: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  notRenewingAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  leavingAt: Date | null;

  /** The last reminder sent: 90, 60 or 30 days before the end. */
  @Column({ type: 'int', nullable: true })
  reminded: number | null;

  @Column({ type: 'uuid', nullable: true })
  newBookingId: string | null;

  /** When the tenant ticked "I agree" to the new year's page. */
  @Column({ type: 'timestamptz', nullable: true })
  agreedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  paidAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
