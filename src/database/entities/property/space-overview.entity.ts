// database/entities/property/space-overview.entity.ts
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

export enum HousemateGender {
  MALE = 'male',
  FEMALE = 'female',
  ANY = 'any',
}

@Entity('space_overview')
@Index(['propertyId'])
export class SpaceOverview {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  propertyId: string;

  @OneToOne(() => Property, (property) => property.spaceOverview)
  @JoinColumn({ name: 'propertyId' })
  property: Property;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  propertySize: number;

  @Column({ nullable: true })
  numberOfBedrooms: string;

  @Column({ nullable: true })
  housemateCount: string;

  @Column({
    type: 'enum',
    enum: HousemateGender,
    nullable: true,
  })
  housemateGender: HousemateGender;

  @Column({ nullable: true })
  suitableFor: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ default: false })
  bedroomFurnished: boolean;

  @Column({ type: 'json', nullable: true })
  bedroomFeatures: string[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
