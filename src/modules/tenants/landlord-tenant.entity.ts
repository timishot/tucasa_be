import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

/** A tenancy agreement, ID or receipt, in the private store. */
export interface TenantFile {
  id: string;
  key: string;
  name: string;
  type: string;
  bytes: number;
  at: string;
}

/** A tenant the landlord found themselves and added to TuCasa by hand. Tenants who booked on TuCasa come from their bookings. */
@Entity('landlord_tenant')
@Index(['landlordUserId'])
export class LandlordTenant {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** The landlord's user id. */
  @Column('uuid')
  landlordUserId: string;

  @Column('uuid')
  propertyId: string;

  @Column({ length: 100 })
  name: string;

  @Column({ type: 'varchar', length: 200, nullable: true })
  email: string | null;

  @Column({ length: 30 })
  phone: string;

  @Column({ type: 'varchar', length: 60, nullable: true })
  unit: string | null;

  /** Naira a year. */
  @Column('int')
  rentAYear: number;

  @Column('date')
  movedInOn: string;

  @Column({ type: 'date', nullable: true })
  leaseEndsOn: string | null;

  @Column({ type: 'varchar', length: 100, nullable: true })
  emergencyName: string | null;

  @Column({ type: 'varchar', length: 30, nullable: true })
  emergencyPhone: string | null;

  @Column({ type: 'varchar', length: 500, nullable: true })
  notes: string | null;

  /** Set when the landlord marks them as moved out. */
  @Column({ type: 'date', nullable: true })
  movedOutOn: string | null;

  /** Papers the landlord keeps about them. Only the landlord can open these. */
  @Column({ type: 'jsonb', default: [] })
  files: TenantFile[];

  /** When we emailed them an invite to TuCasa. */
  @Column({ type: 'timestamptz', nullable: true })
  invitedAt: Date | null;

  /** Their account, once they've said they live there. Until then the landlord isn't told whether they have one. */
  @Column({ type: 'uuid', nullable: true })
  acceptedById: string | null;

  /** They said it isn't them. Never sent to the landlord. */
  @Column({ type: 'timestamptz', nullable: true, select: false })
  declinedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
