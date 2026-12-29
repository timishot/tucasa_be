import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';
import type { StaffRole } from './staff-member.entity';

/** Someone we've asked to join TuCasa's staff. Super admin, Finance and Head of ops wait for a second Super admin first. */
@Entity('staff_invites')
export class StaffInvite {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 160 })
  name: string;

  @Column({ type: 'varchar', length: 200 })
  email: string;

  @Column({ type: 'varchar', length: 20 })
  role: StaffRole;

  @Column({ type: 'text', array: true, default: '{}' })
  zoneIds: string[];

  @Column({ default: false })
  cityLead: boolean;

  @Column({ default: false })
  headOfOps: boolean;

  /** Only a fingerprint: the link itself is in the email. */
  @Column({ type: 'varchar', length: 64, nullable: true })
  tokenHash: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  @Column({ type: 'varchar', length: 12, default: 'waiting' })
  status: 'waiting' | 'sent' | 'joined' | 'cancelled';

  @Column({ type: 'uuid', nullable: true })
  invitedById: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
