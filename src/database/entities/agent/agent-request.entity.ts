// database/entities/agent/agent-request.entity.ts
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

export enum AgentRequestStatus {
  OPEN = 'open',
  ASSIGNED = 'assigned',
  DECLINED = 'declined',
  CANCELLED = 'cancelled',
}

/** A landlord asking TuCasa for a caretaker. Admins answer it. */
@Entity('agent_request')
@Index(['status'])
@Index(['landlordId'])
export class AgentRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  landlordId: string;

  @ManyToOne(() => Landlord, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'landlordId' })
  landlord: Landlord;

  @Column({ type: 'text', nullable: true })
  note: string | null;

  @Column({ type: 'varchar', nullable: true })
  areas: string | null;

  /** The homes they want looked after; null for all of them. */
  @Column({ type: 'uuid', array: true, nullable: true })
  propertyIds: string[] | null;

  /** They picked areas, so homes they list there later are included too. */
  @Column({ type: 'boolean', default: false })
  forNewHomes: boolean;

  @Column({
    type: 'enum',
    enum: AgentRequestStatus,
    default: AgentRequestStatus.OPEN,
  })
  status: AgentRequestStatus;

  @Column({ type: 'uuid', nullable: true })
  assignmentId: string | null;

  @Column({ type: 'uuid', nullable: true })
  handledById: string | null;

  @Column({ type: 'text', nullable: true })
  declineReason: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
