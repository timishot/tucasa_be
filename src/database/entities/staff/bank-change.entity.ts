import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** A new payout account for a landlord or agent, once they've confirmed it with a code. One that Support enters goes to Finance too. */
@Entity('bank_changes')
export class BankChange {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @Column({ type: 'varchar', length: 120 })
  bankName: string;

  @Column({ type: 'varchar', length: 20 })
  bankCode: string;

  @Column({ type: 'varchar', length: 20 })
  accountNumber: string;

  /** staff: Support, for them. owner: on their own page. visit: their first one, at a visit to list their home. */
  @Column({ type: 'varchar', length: 8, default: 'staff' })
  source: 'staff' | 'owner' | 'visit';

  /** The name their bank has for it. */
  @Column({ type: 'varchar', length: 160 })
  accountName: string;

  /** A letter or statement, kept privately. */
  @Column({ type: 'varchar', length: 300, nullable: true })
  proof: string | null;

  @Column({ type: 'text' })
  why: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  codeHash: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  codeSentAt: Date | null;

  @Column({ type: 'int', default: 0 })
  codeTries: number;

  /** Every wrong code, over all the codes we sent for this change. */
  @Column({ type: 'int', default: 0 })
  wrongCodes: number;

  @Column({ type: 'timestamptz', nullable: true })
  confirmedAt: Date | null;

  /** code: waiting for them to read us the code. waiting: with Finance, and their payouts wait too. */
  @Column({ type: 'varchar', length: 12, default: 'code' })
  status: 'code' | 'waiting' | 'approved' | 'cancelled';

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
