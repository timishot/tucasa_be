// database/entities/landlord.entity.ts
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

import { LandlordVerification } from './landlord-verification.entity';
import { Users } from '@database/entities';
import { Property } from '@entities/property/property.entity';
import { Management } from '@entities/management/management.entity';

export enum LandlordStatus {
  PENDING = 'pending',
  ACTIVE = 'active',
  SUSPENDED = 'suspended',
  INACTIVE = 'inactive',
}

export enum LandlordType {
  PRIVATE = 'private',
  AGENCY = 'agency',
}

@Entity('landlord')
@Index(['userId'])
@Index(['status'])
@Index(['type'])
export class Landlord {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  userId: string;

  @OneToOne(() => Users)
  @JoinColumn({ name: 'userId' })
  user: Users;

  @Column({
    type: 'enum',
    enum: LandlordStatus,
    default: LandlordStatus.PENDING,
  })
  status: LandlordStatus;

  @Column({
    type: 'enum',
    enum: LandlordType,
    nullable: true,
  })
  type: LandlordType;

  @Column({ nullable: true })
  totalProperties: string;

  @Column({ nullable: true })
  country: string;

  @Column({ nullable: true })
  phoneNumber: string;

  @Column({ type: 'timestamp', nullable: true })
  verifiedAt: Date;

  @Column({ type: 'uuid', nullable: true })
  verifiedBy: string;

  /** Where TuCasa sends this landlord's rent. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  payoutBankName: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  payoutAccountNumber: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  payoutAccountName: string | null;

  /** Paystack bank code; set once the account has been checked with the bank. */
  @Column({ type: 'varchar', length: 20, nullable: true })
  payoutBankCode: string | null;

  /** Paystack transfer recipient for this account, made on the first transfer. */
  @Column({ type: 'varchar', length: 100, nullable: true })
  payoutRecipientCode: string | null;

  @OneToMany(() => Property, (property) => property.landlord)
  properties: Property[];

  @OneToOne(() => Management, (management) => management.landlord)
  @JoinColumn()
  management: Management;

  @OneToOne(() => LandlordVerification, (verification) => verification.landlord)
  verification: LandlordVerification;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
