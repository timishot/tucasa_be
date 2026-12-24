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
import { Booking } from '@entities/booking/booking.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { Users } from '@database/entities';


export enum PayoutStatus {
  BLOCKED = 'BLOCKED',
  ELIGIBLE = 'ELIGIBLE',
  APPROVED = 'APPROVED',
  PROCESSING = 'PROCESSING',
  SUCCESS = 'SUCCESS',
  FAILED = 'FAILED',
  REVERSED = 'REVERSED',
}

@Entity('payouts')
@Index(['bookingId'])
@Index(['landlordId'])
@Index(['status'])
@Index(['reference'], { unique: true })
export class Payout {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  bookingId: string;

  @ManyToOne(() => Booking)
  @JoinColumn({ name: 'bookingId' })
  booking: Booking;

  /** Set for a landlord's rent. */
  @Column({ type: 'uuid', nullable: true })
  landlordId: string | null;

  @ManyToOne(() => Landlord, { nullable: true })
  @JoinColumn({ name: 'landlordId' })
  landlord: Landlord | null;

  /** Set for an agent's share. */
  @Column({ type: 'uuid', nullable: true })
  agentId: string | null;

  /** The share of a payment (payment_allocations row) this pays out. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  allocationId: string | null;

  /** Set when this pays a viewing fee to whoever showed the home (no allocation then). */
  @Column({ type: 'uuid', nullable: true })
  viewingId: string | null;

  /** 'paystack' = sent by Paystack transfer; 'manual' = sent by an admin and recorded. */
  @Column({ type: 'varchar', length: 20, default: 'manual' })
  method: string;

  /** Admin who sent or approved it; null when the daily run sent it. */
  @Column({ type: 'uuid', nullable: true })
  requestedBy: string | null;

  @Column({ type: 'bigint' })
  amountKobo: number;

  @Column({ type: 'varchar', length: 100 })
  reference: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  paystackTransferCode: string;

  @Column({ type: 'varchar', length: 100, nullable: true })
  paystackRecipientCode: string;

  @Column({
    type: 'enum',
    enum: PayoutStatus,
    default: PayoutStatus.BLOCKED,
  })
  status: PayoutStatus;

  @Column({ type: 'uuid', nullable: true })
  approvedBy: string;

  @ManyToOne(() => Users, { nullable: true })
  @JoinColumn({ name: 'approvedBy' })
  approvedByUser: Users;

  /** The bank account it went to ("058:0123456789"), empty when they had none. Null on payouts from before we kept it. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  toAccount: string | null;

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
