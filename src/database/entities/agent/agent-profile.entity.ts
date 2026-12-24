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

/**
 * pending: applied to be a TuCasa agent, waiting for an admin.
 * rejected: an admin turned the application down (role is back to tenant).
 */
export enum AgentStatus {
  PENDING = 'pending',
  ACTIVE = 'active',
  SUSPENDED = 'suspended',
  REJECTED = 'rejected',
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

  /** How much property work they've done: "experienced" (2+ years), "some" or "new". */
  @Column({ type: 'varchar', length: 20, nullable: true })
  experience: string | null;

  /** Their NIN slip, passport or driver's licence, for the review. Admins only: never loaded unless selected by name. */
  @Column({ type: 'varchar', nullable: true, select: false })
  idDocumentUrl: string | null;

  /** Where TuCasa sends the agent's commission. Entered by the agent. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  payoutBankName: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  payoutAccountNumber: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  payoutAccountName: string | null;

  /** Paystack bank code; set once the account has been checked with the bank. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  payoutBankCode: string | null;

  /** Paystack transfer recipient for this account, made on the first transfer. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  payoutRecipientCode: string | null;

  /** Admin who approved or rejected a TuCasa application. */
  @Column({ type: 'uuid', nullable: true })
  reviewedById: string | null;

  @Column({ type: 'text', nullable: true })
  rejectionReason: string | null;

  /** The invite code they applied with. */
  @Column({ type: 'uuid', nullable: true })
  codeId: string | null;

  /** Ops meets every applicant. This is when and where. */
  @Column({ type: 'timestamptz', nullable: true })
  meetAt: Date | null;

  @Column({ type: 'varchar', length: 200, nullable: true })
  meetPlace: string | null;

  @Column({ type: 'uuid', nullable: true })
  meetById: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  metAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  metById: string | null;

  @Column({ type: 'text', nullable: true })
  metNote: string | null;

  /** Their ID was looked at beside the person. */
  @Column({ type: 'timestamptz', nullable: true })
  idCheckedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  idCheckedById: string | null;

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
