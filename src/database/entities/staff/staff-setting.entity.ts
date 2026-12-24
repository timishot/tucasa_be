import { Column, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/** One TuCasa-wide choice made in Settings. */
@Entity('staff_settings')
export class StaffSetting {
  @PrimaryColumn({ type: 'varchar', length: 40 })
  key: string;

  @Column({ type: 'jsonb' })
  value: unknown;

  @Column({ type: 'uuid', nullable: true })
  updatedById: string | null;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
