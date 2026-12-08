import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Payment } from './payment.entity';
import { Booking } from '@entities/booking/booking.entity';
import { Landlord } from '@entities/landlord/landlord.entity';

export enum AllocationType {
  RENT = 'RENT',
  AGREEMENT_FEE = 'AGREEMENT_FEE',
  CAUTION_FEE = 'CAUTION_FEE',
  COMMISSION = 'COMMISSION',
}

export enum BeneficiaryType {
  LANDLORD = 'LANDLORD',
  TU_CASA = 'TU_CASA',
  TENANT = 'TENANT',
}

export enum AllocationStatus {
  HELD = 'HELD',
  RELEASED = 'RELEASED',
  REFUNDED = 'REFUNDED',
}

@Entity('payment_allocations')
@Index(['paymentId'])
@Index(['bookingId'])
@Index(['type'])
export class PaymentAllocation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  paymentId: string;

  @ManyToOne(() => Payment, (payment) => payment.allocations, {
    onDelete: 'CASCADE',
  })
  @JoinColumn({ name: 'paymentId' })
  payment: Payment;

  @Column({ type: 'uuid' })
  bookingId: string;

  @ManyToOne(() => Booking)
  @JoinColumn({ name: 'bookingId' })
  booking: Booking;

  @Column({ type: 'enum', enum: AllocationType })
  type: AllocationType;

  @Column({ type: 'bigint' })
  amountKobo: number;

  @Column({ type: 'enum', enum: BeneficiaryType })
  beneficiaryType: BeneficiaryType;

  @Column({ type: 'uuid', nullable: true })
  beneficiaryId: string;

  @ManyToOne(() => Landlord, { nullable: true })
  @JoinColumn({ name: 'beneficiaryId' })
  landlordBeneficiary: Landlord;

  @Column({
    type: 'enum',
    enum: AllocationStatus,
    default: AllocationStatus.HELD,
  })
  status: AllocationStatus;

  @CreateDateColumn()
  createdAt: Date;
}
