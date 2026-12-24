import { Column, CreateDateColumn, Entity, JoinColumn, OneToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Users } from './user.entity';

export enum IdentityCheckStatus {
  /** Photos added, not sent yet. */
  DRAFT = 'draft',
  PENDING = 'pending',
  VERIFIED = 'verified',
  REJECTED = 'rejected',
}

export const IDENTITY_DOCUMENTS = ['national_id', 'passport', 'driver_license'] as const;
export type IdentityDocument = (typeof IDENTITY_DOCUMENTS)[number];

export const IDENTITY_SIDES = ['front', 'back'] as const;
export type IdentitySide = (typeof IDENTITY_SIDES)[number];

export const IDENTITY_REASONS = ['unreadable', 'name_mismatch', 'birthday_mismatch', 'not_accepted', 'expired', 'other'] as const;
export type IdentityReason = (typeof IDENTITY_REASONS)[number];

/** A photo or scan in the private store. The key never leaves the server. */
export interface IdentityFile {
  side: IdentitySide;
  key: string;
  name: string;
  size: number;
  type: string;
}

/** A tenant's ID, checked by TuCasa once. Landlords have their own (landlord_verification). */
@Entity('identity_checks')
export class IdentityCheck {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  userId: string;

  @OneToOne(() => Users, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: Users;

  @Column({ type: 'varchar', length: 20, default: IdentityCheckStatus.DRAFT })
  status: IdentityCheckStatus;

  @Column({ type: 'varchar', length: 30, nullable: true })
  documentType: IdentityDocument | null;

  @Column({ type: 'jsonb', default: () => `'[]'` })
  files: IdentityFile[];

  @Column({ type: 'varchar', length: 30, nullable: true })
  reasonCode: IdentityReason | null;

  /** Why it was turned down, as the tenant reads it. */
  @Column({ type: 'text', nullable: true })
  reason: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  sentAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  checkedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  checkedBy: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
