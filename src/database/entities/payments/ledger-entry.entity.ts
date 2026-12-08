import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  Index,
} from 'typeorm';

export enum LedgerEntryType {
  DEBIT = 'DEBIT',
  CREDIT = 'CREDIT',
}

export enum LedgerAccountCode {
  PAYSTACK_CLEARING = 'PAYSTACK_CLEARING',
  LANDLORD_PAYABLE = 'LANDLORD_PAYABLE',
  AGREEMENT_FEE_PAYABLE = 'AGREEMENT_FEE_PAYABLE',
  CAUTION_DEPOSIT_LIABILITY = 'CAUTION_DEPOSIT_LIABILITY',
  TU_CASA_COMMISSION_REVENUE = 'TU_CASA_COMMISSION_REVENUE',
  REFUND_PAYABLE = 'REFUND_PAYABLE',
  PAYSTACK_FEES_EXPENSE = 'PAYSTACK_FEES_EXPENSE',
  LANDLORD_PAYOUT_PAID = 'LANDLORD_PAYOUT_PAID',
  /** Agent's share of a landlord's rent, owed until TuCasa pays it. */
  AGENT_COMMISSION_PAYABLE = 'AGENT_COMMISSION_PAYABLE',
  AGENT_PAYOUT_PAID = 'AGENT_PAYOUT_PAID',
  /** Commission paid to an agent whose booking was later refunded: to win back. */
  AGENT_COMMISSION_RECOVERABLE = 'AGENT_COMMISSION_RECOVERABLE',
  /** Rent paid out to a landlord whose booking was later refunded: to win back. */
  LANDLORD_PAYOUT_RECOVERABLE = 'LANDLORD_PAYOUT_RECOVERABLE',
}

@Entity('ledger_entries')
@Index(['bookingId'])
@Index(['paymentId'])
@Index(['accountCode'])
@Index(['createdAt'])
export class LedgerEntry {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', nullable: true })
  bookingId: string;

  @Column({ type: 'uuid', nullable: true })
  paymentId: string;

  @Column({ type: 'uuid', nullable: true })
  refundId: string;

  @Column({ type: 'uuid', nullable: true })
  payoutId: string;

  @Column({ type: 'enum', enum: LedgerAccountCode })
  accountCode: LedgerAccountCode;

  @Column({ type: 'enum', enum: LedgerEntryType })
  entryType: LedgerEntryType;

  @Column({ type: 'bigint' })
  amountKobo: number;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, any>;

  @CreateDateColumn()
  createdAt: Date;
}
