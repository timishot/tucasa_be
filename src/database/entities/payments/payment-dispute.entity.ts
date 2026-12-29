import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** A tenant's bank asking for a card payment back, as Paystack tells us. The money it paid for waits. */
@Entity('payment_disputes')
@Index(['paymentId'])
@Index(['viewingId'])
export class PaymentDispute {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Paystack's own number for it. */
  @Column({ type: 'varchar', length: 40, unique: true })
  paystackId: string;

  @Column({ type: 'uuid', nullable: true })
  paymentId: string | null;

  /** Set instead when it's about an inspection fee. */
  @Column({ type: 'uuid', nullable: true })
  viewingId: string | null;

  /** won: TuCasa kept the money. lost: it went back to the tenant. */
  @Column({ type: 'varchar', length: 8, default: 'open' })
  status: 'open' | 'won' | 'lost';

  /** How Paystack says it ended. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  resolution: string | null;

  @Column({ type: 'bigint', nullable: true })
  amountKobo: number | null;

  /** When Paystack needs an answer by. */
  @Column({ type: 'timestamptz', nullable: true })
  dueAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  closedAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
