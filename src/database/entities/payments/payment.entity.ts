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
import { Booking } from '@entities/booking/booking.entity';
import { Users } from '@database/entities';
import { PaymentAllocation } from './payment-allocation.entity';
import { Refund } from './refund.entity';

export enum PaymentStatus {
  PENDING = 'PENDING',
  PROCESSING = 'PROCESSING',
  SUCCESS = 'SUCCESS',
  FAILED = 'FAILED',
  ABANDONED = 'ABANDONED',
  REVERSED = 'REVERSED',
  REQUIRES_REVIEW = 'REQUIRES_REVIEW',
}

export enum PaymentChannel {
  CARD = 'CARD',
  BANK = 'BANK',
  USSD = 'USSD',
  QR = 'QR',
  MOBILE_MONEY = 'MOBILE_MONEY',
  UNKNOWN = 'UNKNOWN',
}

@Entity('payments')
@Index(['bookingId'])
@Index(['tenantId'])
@Index(['status'])
@Index(['reference'], { unique: true })
@Index(['paystackReference'], {
  unique: true,
  where: '"paystackReference" IS NOT NULL',
})
export class Payment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  bookingId: string;

  @ManyToOne(() => Booking)
  @JoinColumn({ name: 'bookingId' })
  booking: Booking;

  /** Inspection fees taken off this payment, checked again when it goes through. */
  @Column({ type: 'bigint', default: 0, transformer: { to: (v?: number) => v, from: (v: string | null) => Number(v ?? 0) } })
  creditKobo: number;

  /** Pays for another year. It stays on the ending year's booking until it goes through, then moves to the new one. */
  @Column({ type: 'uuid', nullable: true })
  renewalId: string | null;

  @Column({ type: 'uuid' })
  tenantId: string;

  @ManyToOne(() => Users)
  @JoinColumn({ name: 'tenantId' })
  tenant: Users;

  @Column({ type: 'varchar', length: 100 })
  reference: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  paystackReference: string;

  @Column({ type: 'bigint' })
  amountKobo: number;

  @Column({ type: 'varchar', length: 3, default: 'NGN' })
  currency: string;

  @Column({
    type: 'enum',
    enum: PaymentStatus,
    default: PaymentStatus.PENDING,
  })
  status: PaymentStatus;

  @Column({
    type: 'enum',
    enum: PaymentChannel,
    default: PaymentChannel.UNKNOWN,
  })
  channel: PaymentChannel;

  @Column({ type: 'jsonb', nullable: true })
  gatewayResponse: Record<string, any>;

  @Column({ type: 'text', nullable: true })
  authorizationUrl: string;

  @Column({ type: 'timestamp', nullable: true })
  paidAt: Date;

  @Column({ type: 'int', default: 0 })
  attempts: number;

  @Column({ type: 'text', nullable: true })
  failureReason: string;

  @OneToMany(() => PaymentAllocation, (alloc) => alloc.payment, {
    cascade: ['insert'],
  })
  allocations: PaymentAllocation[];

  @OneToMany(() => Refund, (refund) => refund.payment)
  refunds: Refund[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
