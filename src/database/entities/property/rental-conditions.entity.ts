// database/entities/property/rental-conditions.entity.ts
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
import { Property } from './property.entity';
import { CustomFee } from './custom-fee.entity';

export enum FeeType {
  INCLUDED = 'included',
  SEPARATE = 'separate',
}

export enum Frequency {
  ONCE = 'once',
  MONTHLY = 'monthly',
  YEARLY = 'yearly',
}

export enum CalculationType {
  ESTIMATE = 'estimate',
  EXACT = 'exact',
}

export enum CancellationPolicy {
  FLEXIBLE = 'flexible',
  MODERATE = 'moderate',
  STRICT = 'strict',
  VERY_STRICT = 'very_strict',
}

export enum DamageType {
  REFUNDABLE = 'refundable',
  NON_REFUNDABLE = 'non_refundable',
}

@Entity('rental_conditions')
@Index(['propertyId'])
export class RentalConditions {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  propertyId: string;

  @OneToOne(() => Property, (property) => property.rentalConditions)
  @JoinColumn({ name: 'propertyId' })
  property: Property;

  // @Column({ nullable: false })
  // price: string;

  // Miscellaneous Fee
  @Column({ default: false })
  hasMiscellaneousFee: boolean;

  @Column({ type: 'enum', enum: FeeType, nullable: true })
  miscellaneousType: FeeType;

  @Column({ nullable: true })
  miscellaneousDescription: string;

  @Column({ type: 'enum', enum: Frequency, nullable: true })
  miscellaneousFrequency: Frequency;

  @Column({ nullable: true })
  miscellaneousFee: string;

  // Damage Fee
  @Column({ default: false })
  hasDamageFee: boolean;

  @Column({ type: 'enum', enum: DamageType, nullable: true })
  damageType: DamageType;

  @Column({ nullable: true })
  damageFee: string;

  @Column({ default: true })
  damageRefundable: boolean;

  @Column({ nullable: true })
  damageDescription: string;

  // Cancellation Policy
  @Column({
    type: 'enum',
    enum: CancellationPolicy,
    default: CancellationPolicy.MODERATE,
  })
  cancellationPolicy: CancellationPolicy;

  // Electricity
  @Column({ type: 'enum', enum: FeeType, default: FeeType.INCLUDED, nullable: true })
  electricityType: FeeType | null;

  @Column({ type: 'enum', enum: Frequency, nullable: true })
  electricityFrequency: Frequency;

  @Column({ type: 'enum', enum: CalculationType, nullable: true })
  electricityCalculation: CalculationType;

  @Column({ nullable: true })
  electricityFee: string;

  // Water
  @Column({ type: 'enum', enum: FeeType, default: FeeType.INCLUDED, nullable: true })
  waterType: FeeType | null;

  @Column({ type: 'enum', enum: Frequency, nullable: true })
  waterFrequency: Frequency;

  @Column({ type: 'enum', enum: CalculationType, nullable: true })
  waterCalculation: CalculationType;

  @Column({ nullable: true })
  waterFee: string;

  // Waste Disposal
  @Column({ type: 'enum', enum: FeeType, default: FeeType.INCLUDED, nullable: true })
  wasteDisposalType: FeeType | null;

  @Column({ type: 'enum', enum: Frequency, nullable: true })
  wasteDisposalFrequency: Frequency;

  @Column({ type: 'enum', enum: CalculationType, nullable: true })
  wasteDisposalCalculation: CalculationType;

  @Column({ nullable: true })
  wasteDisposalFee: string;

  // Internet
  @Column({ type: 'enum', enum: FeeType, default: FeeType.INCLUDED, nullable: true })
  internetType: FeeType | null;

  @Column({ type: 'enum', enum: Frequency, nullable: true })
  internetFrequency: Frequency;

  @Column({ type: 'enum', enum: CalculationType, nullable: true })
  internetCalculation: CalculationType;

  @Column({ nullable: true })
  internetFee: string;

  @OneToMany(() => CustomFee, (customFee) => customFee.rentalConditions)
  customFees: CustomFee[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
