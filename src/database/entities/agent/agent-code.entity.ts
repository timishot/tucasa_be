// database/entities/agent/agent-code.entity.ts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

/**
 * A one-use code an admin gives someone they've hired as a TuCasa agent.
 * Entering it while applying skips the approval queue.
 */
@Entity('agent_code')
export class AgentCode {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', unique: true })
  code: string;

  /** Who the code is for, e.g. "Ada, Lekki caretaker". */
  @Column({ type: 'varchar', nullable: true })
  note: string | null;

  @Column({ type: 'uuid' })
  createdById: string;

  @Column({ type: 'timestamptz', nullable: true })
  expiresAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  usedById: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  usedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}
