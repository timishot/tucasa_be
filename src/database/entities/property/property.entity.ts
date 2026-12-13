// database/entities/property/property.entity.ts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToOne,
  OneToMany,
  JoinColumn,
  Index,
} from 'typeorm';
import { SpaceOverview } from './space-overview.entity';
import { Area } from './area.entity';
import { Amenities } from './amenities.entity';
import { RentalConditions } from './rental-conditions.entity';
import { RulesPreferences } from './rules-preferences.entity';
import { Media } from './media.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { Booking } from '@entities/booking/booking.entity';

export enum PropertyStatus {
  DRAFT = 'draft',
  PENDING = 'pending',
  PUBLISHED = 'published',
  RENTED = 'rented',
  INACTIVE = 'inactive',
}

export enum PropertyType {
  ENTIRE = 'entire',
  PRIVATE = 'private',
  SHARED = 'shared',
}

export enum ListingType {
  HOUSE = 'house',
  APARTMENT = 'apartment',
  DUPLEX = 'duplex',
  TERRACE = 'terrace',
  BUNGALOW = 'bungalow',
  STUDIO = 'studio',
  SELF_CONTAIN = 'self_contain',
  MINI_FLAT = 'mini_flat',
}

@Entity('property')
@Index(['landlordId'])
@Index(['status'])
@Index(['lga', 'state', 'country'])
export class Property {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  landlordId: string;

  @ManyToOne(() => Landlord, (landlord) => landlord.properties)
  @JoinColumn({ name: 'landlordId' })
  landlord: Landlord;

  @Column({
    type: 'enum',
    enum: PropertyStatus,
    default: PropertyStatus.DRAFT,
  })
  status: PropertyStatus;

  @Column({ nullable: true })
  lga: string;

  @Column({ nullable: true })
  state: string;

  @Column({ nullable: true })
  country: string;

  @Column({ nullable: true })
  address: string;

  @Column({ nullable: true })
  street: string;

  @Column({ nullable: true })
  zipCode: string;

  /** Where the gate is, from the landlord's pin. Others only see it rounded (toPublicProperty). */
  @Column({ type: 'double precision', nullable: true })
  latitude: number | null;

  @Column({ type: 'double precision', nullable: true })
  longitude: number | null;

  @Column({
    type: 'enum',
    enum: PropertyType,
    nullable: true,
  })
  propertyType: PropertyType;

  @Column({
    type: 'enum',
    enum: ListingType,
    nullable: true,
  })
  listingType: ListingType;

  @Column({ type: 'decimal', precision: 10, scale: 2, nullable: true })
  price: number;

  @Column({ nullable: true })
  currency: string;

  @Column({ nullable: true })
  period: number; // months

  @Column({ type: 'timestamp', nullable: true })
  verifiedAt: Date;

  @Column({ type: 'uuid', nullable: true })
  verifiedBy: string;

  @OneToOne(() => SpaceOverview, (spaceOverview) => spaceOverview.property)
  spaceOverview: SpaceOverview;

  @OneToOne(() => Area, (area) => area.property)
  area: Area;

  @OneToOne(() => Amenities, (amenities) => amenities.property)
  amenities: Amenities;

  @OneToOne(
    () => RentalConditions,
    (rentalConditions) => rentalConditions.property,
  )
  rentalConditions: RentalConditions;

  @OneToOne(
    () => RulesPreferences,
    (rulesPreferences) => rulesPreferences.property,
  )
  rulesPreferences: RulesPreferences;

  @OneToOne(() => Media, (media) => media.property)
  media: Media;

  @OneToMany(() => Booking, (booking) => booking.property)
  bookings: Booking[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
