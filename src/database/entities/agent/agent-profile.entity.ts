// database/entities/agent/agent-profile.entity.ts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToOne,
  OneToMany,
  JoinColumn,
  Index,
} from 'typeorm';
import { Users } from '@database/entities';
import { AgentAssignment } from './agent-assignment.entity';

/**
 * tucasa: a caretaker employed by TuCasa; admins create and assign them.
 * personal: a landlord's own agent, invited and managed by that landlord.
 */
export enum AgentKind {
  TUCASA = 'tucasa',
  PERSONAL = 'personal',
}

export enum AgentStatus {
  ACTIVE = 'active',
  SUSPENDED = 'suspended',
}

/** TuCasa caretakers always earn this share of the rent. */
export const TUCASA_AGENT_COMMISSION_PCT = 10;

/** A user with the `agent` role: who they are and how they're paid. */
@Entity('agent_profile')
@Index(['kind'])
@Index(['status'])
export class AgentProfile {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  userId: string;

  @OneToOne(() => Users)
  @JoinColumn({ name: 'userId' })
  user: Users;

  @Column({ type: 'enum', enum: AgentKind })
  kind: AgentKind;

  @Column({ type: 'enum', enum: AgentStatus, default: AgentStatus.ACTIVE })
  status: AgentStatus;

  /** Default share of rent (percent) for new assignments. */
  @Column({
    type: 'numeric',
    precision: 5,
    scale: 2,
    default: TUCASA_AGENT_COMMISSION_PCT,
    transformer: { to: (v: number) => v, from: (v: string) => Number(v) },
  })
  defaultCommissionPct: number;

  @Column({ nullable: true })
  phoneNumber: string;

  /** Areas the agent covers, free text, e.g. "Lekki, Ajah". */
  @Column({ nullable: true })
  areas: string;

  @Column({ type: 'text', nullable: true })
  bio: string;

  /** Admin (tucasa) or landlord user (personal) who added the agent. */
  @Column({ type: 'uuid', nullable: true })
  createdById: string;

  @OneToMany(() => AgentAssignment, (assignment) => assignment.agent)
  assignments: AgentAssignment[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
