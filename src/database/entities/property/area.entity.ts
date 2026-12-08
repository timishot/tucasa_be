// // database/entities/property/area.entity.ts
// import {
//   Entity,
//   PrimaryGeneratedColumn,
//   Column,
//   CreateDateColumn,
//   UpdateDateColumn,
//   OneToOne,
//   JoinColumn,
//   Index,
// } from 'typeorm';
// import { Property } from './property.entity';
//
// export enum AccessType {
//   PRIVATE = 'private',
//   SHARED = 'shared',
//   NONE = 'none',
// }
//
// @Entity('area')
// @Index(['propertyId'])
// export class Area {
//   @PrimaryGeneratedColumn('uuid')
//   id: string;
//
//   @Column({ type: 'uuid', unique: true })
//   propertyId: string;
//
//   @OneToOne(() => Property, (property) => property.area)
//   @JoinColumn({ name: 'propertyId' })
//   property: Property;
//
//   // Kitchen
//   @Column({ type: 'enum', enum: AccessType, default: AccessType.NONE })
//   kitchenType: AccessType;
//
//   @Column({ nullable: true })
//   kitchenSharedNumber: number;
//
//   @Column({ type: 'json', nullable: true })
//   kitchenAmenities: string[];
//
//   // Toilet
//   @Column({ type: 'enum', enum: AccessType, default: AccessType.NONE })
//   toiletType: AccessType;
//
//   @Column({ nullable: true })
//   toiletNumber: number;
//
//   @Column({ nullable: true })
//   toiletSharedNumber: number;
//
//   // Bathroom
//   @Column({ type: 'enum', enum: AccessType, default: AccessType.NONE })
//   bathroomType: AccessType;
//
//   @Column({ nullable: true })
//   bathroomNumber: number;
//
//   @Column({ nullable: true })
//   bathroomSharedNumber: number;
//
//   @Column({ type: 'json', nullable: true })
//   bathroomAmenities: string[];
//
//   // Living Room
//   @Column({ type: 'enum', enum: AccessType, default: AccessType.NONE })
//   livingRoomType: AccessType;
//
//   @Column({ default: false })
//   livingRoomFurnished: boolean;
//
//   @Column({ type: 'json', nullable: true })
//   livingRoomAmenities: string[];
//
//   // Additional Spaces
//   @Column({ type: 'json', nullable: true })
//   additionalSpaces: string[];
//
//   @CreateDateColumn()
//   createdAt: Date;
//
//   @UpdateDateColumn()
//   updatedAt: Date;
// }

// database/entities/property/area.entity.ts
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

export enum AccessType {
  PRIVATE = 'private',
  SHARED = 'shared',
}

export enum LivingRoomAccessType {
  PRIVATE = 'private',
  SHARED = 'shared',
  NONE = 'none',
}

@Entity('area')
@Index(['propertyId'])
export class Area {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  propertyId: string;

  @OneToOne(() => Property, (property) => property.area)
  @JoinColumn({ name: 'propertyId' })
  property: Property;

  // Kitchen - No NONE option
  @Column({ type: 'enum', enum: AccessType, default: AccessType.PRIVATE })
  kitchenType: AccessType;

  @Column({ nullable: true })
  kitchenSharedNumber: number;

  @Column({ type: 'json', nullable: true })
  kitchenAmenities: string[];

  // Toilet - No NONE option
  @Column({ type: 'enum', enum: AccessType, default: AccessType.PRIVATE })
  toiletType: AccessType;

  @Column({ nullable: true })
  toiletNumber: number;

  @Column({ nullable: true })
  toiletSharedNumber: number;

  // Bathroom - No NONE option
  @Column({ type: 'enum', enum: AccessType, default: AccessType.PRIVATE })
  bathroomType: AccessType;

  @Column({ nullable: true })
  bathroomNumber: number;

  @Column({ nullable: true })
  bathroomSharedNumber: number;

  @Column({ type: 'json', nullable: true })
  bathroomAmenities: string[];

  // Living Room - Has NONE option
  @Column({ type: 'enum', enum: LivingRoomAccessType, default: LivingRoomAccessType.NONE })
  livingRoomType: LivingRoomAccessType;

  @Column({ default: false })
  livingRoomFurnished: boolean;

  @Column({ type: 'json', nullable: true })
  livingRoomAmenities: string[];

  // Additional Spaces
  @Column({ type: 'json', nullable: true })
  additionalSpaces: string[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}