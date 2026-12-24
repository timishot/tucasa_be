// database/entities/property/amenities.entity.ts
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

export enum WashingMachineType {
  PRIVATE = 'private',
  SHARED = 'shared',
  NONE = 'none',
}

@Entity('amenities')
@Index(['propertyId'])
export class Amenities {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  propertyId: string;

  @OneToOne(() => Property, (property) => property.amenities)
  @JoinColumn({ name: 'propertyId' })
  property: Property;

  // Utilities
  @Column({ default: false })
  hasWifi: boolean;

  @Column({ nullable: true })
  wifiSpeed: string;

  @Column({ default: false })
  hasElectricity: boolean;

  @Column({ nullable: true })
  backupPower: string;

  @Column({ default: false })
  hasWater: boolean;

  @Column({ nullable: true })
  waterSource: string;

  // Climate Control
  @Column({ default: false })
  hasAirConditioning: boolean;

  @Column({ nullable: true })
  acType: string;

  @Column({ type: 'json', nullable: true })
  fans: string[];

  // Laundry
  @Column({ default: false })
  hasWashingMachine: boolean;

  @Column({
    type: 'enum',
    enum: WashingMachineType,
    default: WashingMachineType.NONE,
  })
  washingMachineType: WashingMachineType;

  @Column({ type: 'json', nullable: true })
  otherLaundry: string[];

  // Recreation & Security
  @Column({ type: 'json', nullable: true })
  recreation: string[];

  @Column({ type: 'json', nullable: true })
  security: string[];

  @Column({ type: 'json', nullable: true })
  accessibility: string[];

  /** Everything ticked on "What's here?", in the landlord's words. */
  @Column({ type: 'jsonb', nullable: true })
  features: string[] | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
