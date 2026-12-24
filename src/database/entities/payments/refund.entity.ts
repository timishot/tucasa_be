import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Payment } from './payment.entity';
import { Booking } from '@entities/booking/booking.entity';
import { Users } from '@database/entities';

export enum RefundStatus {
  REQUESTED = 'REQUESTED',
  UNDER_REVIEW = 'UNDER_REVIEW',
  APPROVED = 'APPROVED',
  PROCESSING = 'PROCESSING',
  SUCCESS = 'SUCCESS',
  FAILED = 'FAILED',
  REJECTED = 'REJECTED',
  REQUIRES_ATTENTION = 'REQUIRES_ATTENTION',
}

@Entity('refunds')
@Index(['paymentId'])
@Index(['bookingId'])
@Index(['status'])
@Index(['reference'], { unique: true })
export class Refund {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  paymentId: string;

  @ManyToOne(() => Payment, (payment) => payment.refunds)
  @JoinColumn({ name: 'paymentId' })
  payment: Payment;

  @Column({ type: 'uuid' })
  bookingId: string;

  @ManyToOne(() => Booking)
  @JoinColumn({ name: 'bookingId' })
  booking: Booking;

  @Column({ type: 'varchar', length: 100 })
  reference: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  paystackRefundReference: string;

  @Column({ type: 'bigint' })
  amountKobo: number;

  /** TuCasa's service fee, kept when the tenant cancels after paying. 0 = a full refund. */
  @Column({ type: 'bigint', default: 0 })
  serviceFeeKeptKobo: number;

  /** Only part of the payment goes back, usually the caution fee after they moved out. The payment itself still stands. */
  @Column({ type: 'boolean', default: false })
  forCaution: boolean;

  /** For a part refund that isn't the caution fee: out of TuCasa's fee, or out of the landlord's rent. */
  @Column({ type: 'varchar', length: 10, nullable: true })
  takenFrom: 'fee' | 'rent' | null;

  @Column({ type: 'text' })
  reason: string;

  @Column({
    type: 'enum',
    enum: RefundStatus,
    default: RefundStatus.REQUESTED,
  })
  status: RefundStatus;

  @Column({ type: 'uuid' })
  requestedBy: string;

  @ManyToOne(() => Users)
  @JoinColumn({ name: 'requestedBy' })
  requestedByUser: Users;

  @Column({ type: 'uuid', nullable: true })
  approvedBy: string;

  @ManyToOne(() => Users, { nullable: true })
  @JoinColumn({ name: 'approvedBy' })
  approvedByUser: Users;

  @Column({ type: 'jsonb', nullable: true })
  gatewayResponse: Record<string, any>;

  @Column({ type: 'text', nullable: true })
  failureReason: string;

  @Column({ type: 'timestamp', nullable: true })
  processedAt: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
