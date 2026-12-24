import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** An agent is waiting for a landlord to agree to a version, because an agent can't agree for them. */
@Entity('agreement_asks')
@Index(['landlordId', 'agentUserId', 'version'], { unique: true })
export class AgreementAsk {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  landlordId: string;

  @Column('uuid')
  agentUserId: string;

  @Column('int')
  version: number;

  @Column({ type: 'timestamptz' })
  askedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  remindedAt: Date | null;
}
