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

  @Column({ type: 'uuid' })
  landlordId: string;

  @ManyToOne(() => Landlord)
  @JoinColumn({ name: 'landlordId' })
  landlord: Landlord;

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
