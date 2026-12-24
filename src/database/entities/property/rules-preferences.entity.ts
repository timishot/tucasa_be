// database/entities/property/rules-preferences.entity.ts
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
import { Property } from './property.entity';

export enum GenderPreference {
  ANY = 'any',
  MALE = 'male',
  FEMALE = 'female',
}

export enum TenantType {
  ANY = 'any',
  STUDENTS = 'students',
  PROFESSIONALS = 'professionals',
  FAMILIES = 'families',
}

export enum YesNo {
  YES = 'yes',
  NO = 'no',
}

export enum YesNoNegotiable {
  YES = 'yes',
  NO = 'no',
  NEGOTIABLE = 'negotiable',
}

export enum SmokingOption {
  YES = 'yes',
  NO = 'no',
  OUTSIDE_ONLY = 'outside_only',
  NEGOTIABLE = 'negotiable',
}

@Entity('rules_preferences')
@Index(['propertyId'])
export class RulesPreferences {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  propertyId: string;

  @OneToOne(() => Property, (property) => property.rulesPreferences)
  @JoinColumn({ name: 'propertyId' })
  property: Property;

  // Tenant Preferences
  @Column({
    type: 'enum',
    enum: GenderPreference,
    default: GenderPreference.ANY,
  })
  preferredGender: GenderPreference;

  @Column({ nullable: true })
  minAge: number;

  @Column({ nullable: true })
  maxAge: number;

  @Column({ type: 'enum', enum: TenantType, default: TenantType.ANY })
  tenantType: TenantType;

  // Rules
  @Column({ type: 'enum', enum: YesNo, default: YesNo.YES })
  couplesAllowed: YesNo;

  @Column({ type: 'enum', enum: YesNo, default: YesNo.YES })
  addressRegistration: YesNo;

  @Column({
    type: 'enum',
    enum: YesNoNegotiable,
    default: YesNoNegotiable.NEGOTIABLE,
  })
  petsAllowed: YesNoNegotiable;

  @Column({ type: 'enum', enum: YesNoNegotiable, default: YesNoNegotiable.NO })
  musicalInstruments: YesNoNegotiable;

  @Column({
    type: 'enum',
    enum: SmokingOption,
    default: SmokingOption.OUTSIDE_ONLY,
  })
  smokingAllowed: SmokingOption;

  // Required Documents
  @Column({ default: true })
  proofOfIdentity: boolean;

  @Column({ default: false })
  proofOfOccupation: boolean;

  @Column({ default: false })
  proofOfIncome: boolean;

  @Column({ default: false })
  proofOfEnrollment: boolean;

  @Column({ default: false })
  guarantorForm: boolean;

  @Column({ default: false })
  previousLandlordReference: boolean;

  @Column({ default: false })
  creditCheck: boolean;

  @Column({ default: false })
  backgroundCheck: boolean;

  @Column({ type: 'text', nullable: true })
  additionalRules: string;

  /** More than one kind of tenant. Empty means the single `tenantType`. */
  @Column({ type: 'jsonb', nullable: true })
  tenantTypes: TenantType[] | null;

  /** Documents they'd like but don't insist on, by the names above. */
  @Column({ type: 'jsonb', nullable: true })
  optionalDocuments: string[] | null;

  /** Their own guarantor form, for tenants to fill in. */
  @Column({ type: 'text', nullable: true })
  guarantorFormUrl: string | null;

  @Column({ type: 'text', nullable: true })
  rulesFileUrl: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  rulesFileName: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
