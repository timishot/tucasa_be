// database/entities/agent/agent-assignment.entity.ts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Landlord } from '@entities/landlord/landlord.entity';
import { AgentProfile } from './agent-profile.entity';

export enum AssignmentStatus {
  /** Invited personal agent who hasn't accepted yet. */
  PENDING = 'pending',
  ACTIVE = 'active',
  ENDED = 'ended',
}

export enum AssignmentSource {
  ADMIN = 'admin',
  LANDLORD_REQUEST = 'landlord_request',
  LANDLORD_INVITE = 'landlord_invite',
}

/** What the agent may do on the landlord's properties. */
export interface AgentPermissions {
  bookings: boolean;
  messages: boolean;
  listings: boolean;
  viewings: boolean;
}

export const DEFAULT_AGENT_PERMISSIONS: AgentPermissions = {
  bookings: true,
  messages: true,
  listings: false,
  viewings: true,
};

/** An agent working for a landlord. */
@Entity('agent_assignment')
@Index(['landlordId', 'status'])
@Index(['agentId', 'status'])
export class AgentAssignment {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  landlordId: string;

  @ManyToOne(() => Landlord, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'landlordId' })
  landlord: Landlord;

  /** Null while a landlord's invite waits for someone without an account. */
  @Column({ type: 'uuid', nullable: true })
  agentId: string | null;

  @ManyToOne(() => AgentProfile, (agent) => agent.assignments, {
    onDelete: 'CASCADE',
    nullable: true,
  })
  @JoinColumn({ name: 'agentId' })
  agent: AgentProfile | null;

  /** Email a landlord invited (lower case); matches the invitee's account. */
  @Index()
  @Column({ type: 'varchar', nullable: true })
  inviteEmail: string | null;

  /** Properties the agent looks after; null means all of the landlord's. */
  @Column({ type: 'uuid', array: true, nullable: true })
  propertyIds: string[] | null;

  /** Agent's share of the rent, in percent. Paid out of the landlord's rent. */
  @Column({
    type: 'numeric',
    precision: 5,
    scale: 2,
    transformer: { to: (v: number) => v, from: (v: string) => Number(v) },
  })
  commissionPct: number;

  @Column({ type: 'jsonb', default: () => `'${JSON.stringify(DEFAULT_AGENT_PERMISSIONS)}'` })
  permissions: AgentPermissions;

  @Column({
    type: 'enum',
    enum: AssignmentStatus,
    default: AssignmentStatus.ACTIVE,
  })
  status: AssignmentStatus;

  @Column({ type: 'enum', enum: AssignmentSource })
  source: AssignmentSource;

  @Column({ type: 'uuid', nullable: true })
  requestId: string | null;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @Column({ type: 'timestamp', nullable: true })
  endedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
