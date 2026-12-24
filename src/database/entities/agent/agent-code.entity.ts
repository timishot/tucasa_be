// database/entities/agent/agent-code.entity.ts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
} from 'typeorm';

/**
 * A code staff give people they'd like to apply as TuCasa agents.
 * It says who sent them. Every application is still reviewed.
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

  /** How many people may apply with it, and how many have. */
  @Column({ type: 'int', default: 1 })
  maxUses: number;

  @Column({ type: 'int', default: 0 })
  uses: number;

  /** Staff turned it off. */
  @Column({ type: 'timestamptz', nullable: true })
  offAt: Date | null;

  /** Who we emailed it to. */
  @Column({ type: 'varchar', length: 254, nullable: true })
  email: string | null;

  /** The areas they were invited to cover. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  areas: string | null;

  /** The last person who used it. */
  @Column({ type: 'uuid', nullable: true })
  usedById: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  usedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}
