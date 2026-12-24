import { Column, CreateDateColumn, Entity, JoinColumn, OneToOne, PrimaryColumn } from 'typeorm';
import { Users } from '@database/entities/auth/user.entity';

export const STAFF_ROLES = ['super_admin', 'ops', 'finance', 'support', 'read_only'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

/** Days are 1 (Monday) to 7 (Sunday), times are "10:00". */
export type WeeklyTimes = Record<string, string[]>;

/** Someone who works at TuCasa. City lead and Head of ops are switches on an Ops person. */
@Entity('staff_members')
export class StaffMember {
  @PrimaryColumn({ type: 'uuid' })
  userId: string;

  @OneToOne(() => Users, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: Users;

  @Column({ type: 'varchar', length: 20 })
  role: StaffRole;

  /** The zones they cover. Empty means every zone. */
  @Column({ type: 'text', array: true, default: '{}' })
  zoneIds: string[];

  @Column({ default: false })
  cityLead: boolean;

  @Column({ default: false })
  headOfOps: boolean;

  @Column({ type: 'varchar', length: 20, nullable: true })
  phone: string | null;

  /** When they can go on home checks. */
  @Column({ type: 'jsonb', default: {} })
  weeklyTimes: WeeklyTimes;

  /** The secret part of the link their own calendar app reads. */
  @Column({ type: 'varchar', length: 64, nullable: true, unique: true })
  calendarToken: string | null;

  @Column({ default: true })
  active: boolean;

  /** They can move money or change staff, so they turn on two-step login before anything else. */
  @Column({ default: false })
  needsTwoStep: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  lastActiveAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
