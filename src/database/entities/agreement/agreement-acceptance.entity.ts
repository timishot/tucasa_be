import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** A landlord agreed to one version. It covers all their homes. */
@Entity('agreement_acceptances')
@Index(['landlordId', 'version'], { unique: true })
export class AgreementAcceptance {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  landlordId: string;

  @Column('int')
  version: number;

  @Column({ type: 'timestamptz' })
  agreedAt: Date;
}
