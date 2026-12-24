// database/entities/landlord-verification.entity.ts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Landlord } from './landlord.entity';

export enum VerificationStatus {
  PENDING = 'pending',
  VERIFIED = 'verified',
  REJECTED = 'rejected',
  NOT_SUBMITTED = 'not_submitted',
}

@Entity('landlord_verification')
@Index(['landlordId'])
export class LandlordVerification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  landlordId: string;

  @OneToOne(() => Landlord, (landlord) => landlord.verification)
  @JoinColumn({ name: 'landlordId' })
  landlord: Landlord;

  // Email verification is tracked in Users table
  @Column({
    type: 'enum',
    enum: VerificationStatus,
    default: VerificationStatus.NOT_SUBMITTED,
  })
  phoneVerificationStatus: VerificationStatus;

  @Column({ nullable: true })
  phoneVerifiedAt: Date;

  @Column({
    type: 'enum',
    enum: VerificationStatus,
    default: VerificationStatus.NOT_SUBMITTED,
  })
  identityVerificationStatus: VerificationStatus;

  @Column({ type: 'varchar', nullable: true })
  identityDocumentType: string | null;

  @Column({ type: 'text', nullable: true })
  identityDocumentUrl: string | null;

  /** Taken by TuCasa at a listing visit, to compare with the ID. */
  @Column({ type: 'jsonb', nullable: true })
  personPhoto: { key: string; type: string } | null;

  @Column({ type: 'timestamptz', nullable: true })
  personPhotoAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  personPhotoById: string | null;

  @Column({ type: 'timestamp', nullable: true })
  identityVerifiedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  identityVerifiedBy: string | null;

  @Column({ type: 'text', nullable: true })
  rejectionReason: string | null;

  /** An agency's CAC certificate, in the private store. */
  @Column({ type: 'varchar', length: 20, default: 'none' })
  cacStatus: 'none' | 'pending' | 'verified' | 'rejected';

  @Column({ type: 'text', nullable: true })
  cacDocumentKey: string | null;

  /** Why it was turned down. */
  @Column({ type: 'text', nullable: true })
  cacReason: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  cacDecidedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  cacDecidedBy: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
