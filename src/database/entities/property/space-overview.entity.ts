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
import type { RoomDto } from '@/common/dto/room.dto';
import { Property } from './property.entity';

export type Furnishing = 'no' | 'partly' | 'fully';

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

  @Column({ type: 'varchar', length: 40, nullable: true })
  floor: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  furnishing: Furnishing | null;

  @Column({ type: 'jsonb', nullable: true })
  rooms: RoomDto[] | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
