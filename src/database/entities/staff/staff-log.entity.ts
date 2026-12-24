import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** What staff did, and why. Rows are only ever added. */
@Entity('staff_log')
@Index('IDX_staff_log_item', ['itemType', 'itemId'])
@Index('IDX_staff_log_staff', ['staffId', 'createdAt'])
export class StaffLog {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** Empty when TuCasa did it by itself. */
  @Column({ type: 'uuid', nullable: true })
  staffId: string | null;

  /** Kept as it was, in case the account is closed. */
  @Column({ type: 'varchar', length: 160 })
  staffName: string;

  /** "Moved a visit to Kunle Ojo" */
  @Column({ type: 'text' })
  did: string;

  @Column({ type: 'varchar', length: 20 })
  itemType: string;

  @Column({ type: 'varchar', length: 64, nullable: true })
  itemId: string | null;

  /** "2-bed flat in Yaba" */
  @Column({ type: 'varchar', length: 200, nullable: true })
  item: string | null;

  @Column({ type: 'text', nullable: true })
  why: string | null;

  @Column({ type: 'varchar', length: 60, nullable: true })
  zoneId: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
