// database/entities/property/media.entity.ts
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

@Entity('media')
@Index(['propertyId'])
export class Media {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  propertyId: string;

  @OneToOne(() => Property, (property) => property.media)
  @JoinColumn({ name: 'propertyId' })
  property: Property;

  @Column({ type: 'json', nullable: true })
  imageUrls: string[];

  @Column({ nullable: true })
  videoUrl: string;

  @Column({ nullable: true })
  youtubeUrl: string;

  /** 360° photos, one per room, in the order tenants see them. */
  @Column({ type: 'jsonb', default: [] })
  photos360: { url: string; room: string }[];

  @Column({ type: 'varchar', nullable: true })
  floorPlanUrl: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
