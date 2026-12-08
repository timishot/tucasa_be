import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/** How TuCasa pays landlords and agents. A single row, id 1. */
@Entity('payout_settings')
export class PayoutSettings {
  @PrimaryColumn({ type: 'int', default: 1 })
  id: number;

  /** Send shares by Paystack transfer every working morning once their hold ends. */
  @Column({ type: 'boolean', default: false })
  autoEnabled: boolean;

  /** Shares above this wait for an admin to approve them. Null = no limit. */
  @Column({ type: 'bigint', nullable: true })
  approvalThresholdKobo: number | null;

  @Column({ type: 'uuid', nullable: true })
  updatedBy: string | null;

  @Column({ type: 'timestamp', nullable: true })
  lastRunAt: Date | null;

  @Column({ type: 'jsonb', nullable: true })
  lastRunResult: Record<string, number> | null;

  @UpdateDateColumn()
  updatedAt: Date;
}
