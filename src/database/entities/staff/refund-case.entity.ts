import { Column, CreateDateColumn, Entity, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Booking } from '@entities/booking/booking.entity';
import { Payment } from '@entities/payments/payment.entity';

export const REFUND_CASE_KINDS = ['not_as_listed', 'cant_move_in', 'charged_outside', 'other'] as const;
export type RefundCaseKind = (typeof REFUND_CASE_KINDS)[number];
export const DECLINE_REASONS = ['too_late', 'fixed', 'no_proof', 'not_covered'] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];

/** A tenant who has paid wants money back. While it's open, that booking's payouts wait. */
@Entity('refund_cases')
export class RefundCase {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** "RF-311", numbered by the database. */
  @Column({ type: 'varchar', length: 20, insert: false, update: false })
  reference: string;

  @Column({ type: 'uuid' })
  bookingId: string;

  @ManyToOne(() => Booking)
  @JoinColumn({ name: 'bookingId' })
  booking?: Booking;

  @Column({ type: 'uuid' })
  paymentId: string;

  @ManyToOne(() => Payment)
  @JoinColumn({ name: 'paymentId' })
  payment?: Payment;

  @Column({ type: 'uuid' })
  tenantId: string;

  @Column({ type: 'varchar', length: 24 })
  kind: RefundCaseKind;

  /** In the tenant's words. */
  @Column({ type: 'text' })
  says: string;

  @Column({ type: 'jsonb', default: [] })
  photos: { key: string; type: string }[];

  @Column({ type: 'text', nullable: true })
  landlordSays: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  landlordSaidAt: Date | null;

  /** waiting: Finance decided and a second person has to approve. */
  @Column({ type: 'varchar', length: 12, default: 'to_decide' })
  status: 'to_decide' | 'waiting' | 'sent' | 'declined';

  @Column({ type: 'varchar', length: 8, nullable: true })
  outcome: 'full' | 'part' | null;

  @Column({ type: 'bigint', nullable: true })
  amountKobo: string | null;

  /** Where a part refund comes from: our fee or the landlord's payout. */
  @Column({ type: 'varchar', length: 10, nullable: true })
  takenFrom: 'fee' | 'rent' | null;

  @Column({ default: false })
  takeDown: boolean;

  @Column({ type: 'varchar', length: 24, nullable: true })
  declineReason: DeclineReason | null;

  /** What the tenant and landlord were told. */
  @Column({ type: 'text', nullable: true })
  message: string | null;

  @Column({ type: 'uuid', nullable: true })
  refundId: string | null;

  @Column({ type: 'uuid', nullable: true })
  openedById: string | null;

  @Column({ type: 'uuid', nullable: true })
  decidedById: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
