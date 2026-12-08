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
  /** The agent's share, taken out of the landlord's rent. */
  AGENT_COMMISSION = 'AGENT_COMMISSION',
}

export enum BeneficiaryType {
  LANDLORD = 'LANDLORD',
  TU_CASA = 'TU_CASA',
  TENANT = 'TENANT',
  AGENT = 'AGENT',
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

  /** AGENT allocations: the agent profile paid, and the assignment it came from. */
  @Index()
  @Column({ type: 'uuid', nullable: true })
  agentId: string | null;

  @Column({ type: 'uuid', nullable: true })
  agentAssignmentId: string | null;

  /** When the money left TuCasa, and the bank/transfer reference. */
  @Column({ type: 'timestamp', nullable: true })
  releasedAt: Date | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  releaseReference: string | null;

  @Column({ type: 'uuid', nullable: true })
  releasedById: string | null;

  /**
   * Set when a refund reverses an allocation that had been earned (the
   * payment had gone through). A lost-race payment's allocations are
   * marked REFUNDED without it: they never counted.
   */
  @Column({ type: 'timestamp', nullable: true })
  refundedAt: Date | null;

  /** A share refunded after it was paid out, once the money came back. */
  @Column({ type: 'timestamp', nullable: true })
  recoveredAt: Date | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  recoveryReference: string | null;

  /**
   * When this share is approved for payout: the tenant's payment time plus
   * two working days. Until then landlords and agents see it as pending.
   */
  @Column({ type: 'timestamp', nullable: true })
  availableAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}
