import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** A service fee two Super admins agreed on, for one city or everywhere, from a day until a day. */
@Entity('fee_rules')
export class FeeRule {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** An open area's name. Empty means everywhere. */
  @Column({ type: 'varchar', length: 60, nullable: true })
  city: string | null;

  @Column({ type: 'numeric', precision: 5, scale: 2, transformer: { to: (v: number) => v, from: (v: string) => Number(v) } })
  percent: number;

  @Column({ type: 'date' })
  startsOn: string;

  /** The last day it applies. Empty: until it's changed again. */
  @Column({ type: 'date', nullable: true })
  endsOn: string | null;

  @Column({ type: 'text', nullable: true })
  why: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
