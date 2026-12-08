// database/entities/property/custom-fee.entity.ts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { RentalConditions } from '@entities/property/rental-conditions.entity';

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


@Entity('custom_fee')
@Index(['rentalConditionId'])
export class CustomFee {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  rentalConditionId: string;

  @ManyToOne(
    () => RentalConditions,
    (rentalConditions) => rentalConditions.customFees,
  )
  @JoinColumn({ name: 'rentalConditionId' })
  rentalConditions: RentalConditions;

  @Column()
  name: string;

  @Column({ nullable: true })
  description: string;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  amount: number;

  @Column({ nullable: true })
  currency: string;

  @Column({ type: 'enum', enum: Frequency, nullable: true })
  frequency: Frequency;

  @Column({ type: 'enum', enum: FeeType, nullable: true })
  type: FeeType;

  @Column({ type: 'enum', enum: CalculationType, nullable: true })
  calculation: CalculationType;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
