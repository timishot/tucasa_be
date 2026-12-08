import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/** What TuCasa charges tenants on top of the rent. A single row, id 1. */
@Entity('pricing_settings')
export class PricingSettings {
  @PrimaryColumn({ type: 'int', default: 1 })
  id: number;

  /**
   * TuCasa's service fee, as a percentage of the rent. Applies to payments
   * started after a change; payments already started keep their amount.
   */
  @Column({
    type: 'numeric',
    precision: 5,
    scale: 2,
    default: 10,
    transformer: { to: (v: number) => v, from: (v: string | null) => (v == null ? 10 : Number(v)) },
  })
  serviceFeePct: number;

  @Column({ type: 'uuid', nullable: true })
  updatedBy: string | null;

  @UpdateDateColumn()
  updatedAt: Date;
}
