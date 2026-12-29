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
import type { Living } from '@/modules/living/living-rules';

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
  ROOM = 'room',
  HOSTEL_ROOM = 'hostel_room',
}

/** An agent's checklist for a home they look after. */
export interface AgentChecks {
  photos?: boolean;
  meter?: boolean;
  keys?: boolean;
}

/** What a landlord told us when they asked us to list a home for them. */
export interface ListForMe {
  askedAt: string;
  shownBy: 'landlord' | 'other';
  showerName?: string | null;
  showerPhone?: string | null;
  note?: string | null;
}

export interface HomePapers {
  kind: string;
  photos: { key: string; type: string }[];
  /** The name on them is the landlord's. */
  matches: boolean;
  /** Whose name it is when it isn't. */
  whose?: string | null;
  addedAt: string;
}

export interface Pin {
  latitude: number;
  longitude: number;
}

export interface NewPin extends Pin {
  meters: number;
  movedAt: string;
  byId: string;
  /** The walks from the new spot. They go live with it. */
  nearby?: { name: string; minutes: number }[] | null;
}

/** Where a landlord says a checked home is now. Tenants see the old address until TuCasa says yes. */
export interface NewAddress {
  address: string | null;
  street: string | null;
  flat: string | null;
  lga: string | null;
  state: string | null;
  zipCode: string | null;
  movedAt: string;
  byId: string;
}

/** Photos and videos added to a home after TuCasa saw it, that nobody at TuCasa has looked at yet. */
export interface NewPhotos {
  photos: string[];
  videos: string[];
  at: string;
  byId: string;
}

export interface AgentChange {
  price?: number;
  feeKobo?: number;
  description?: string;
  note?: string;
  byId: string;
  at: string;
}

@Entity('property')
@Index(['landlordId'])
@Index(['status'])
@Index(['lga', 'state', 'country'])
// On the words of its address, for searching (HomeSearch migration).
@Index('IDX_property_words', { synchronize: false })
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

  /** What tenants see it called. Without one, homes are named by kind and area. */
  @Column({ type: 'varchar', length: 80, nullable: true })
  title: string | null;

  /** The flat or room number. Tenants only get it once they've paid. */
  @Column({ type: 'varchar', length: 80, nullable: true })
  flat: string | null;

  /** Walks from the pin, worked out when it was dropped: "FUTA South Gate", 3 minutes. */
  @Column({ type: 'jsonb', nullable: true })
  nearby: { name: string; minutes: number }[] | null;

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

  /** When it last went live, for telling people who saved a search. */
  @Column({ type: 'timestamptz', nullable: true })
  publishedAt: Date | null;

  /** Which Ops team covers it. Worked out from the address. */
  @Column({ type: 'varchar', length: 60, nullable: true })
  zoneId: string | null;

  /** When it was sent to TuCasa for a check. */
  @Column({ type: 'timestamptz', nullable: true })
  sentAt: Date | null;

  /** What TuCasa asked them to change before it can go live. */
  @Column({ type: 'text', nullable: true })
  changesAsked: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  changesAskedAt: Date | null;

  /** TuCasa has to see it again after the changes. */
  @Column({ default: false })
  changesNeedVisit: boolean;

  @Column({ type: 'varchar', length: 30, nullable: true })
  turnedDownFor: string | null;

  /** How many times we've reminded them to pick a visit time. */
  @Column({ type: 'int', default: 0 })
  visitNudges: number;

  /** What the agent looking after it has ticked off. */
  @Column({ type: 'jsonb', nullable: true })
  agentChecks: AgentChecks | null;

  /** The agent who listed it for its landlord. Empty when the landlord did. */
  @Column({ type: 'uuid', nullable: true })
  listedById: string | null;

  /** Its agent finished it, and the landlord has to look before TuCasa does. */
  @Column({ type: 'timestamptz', nullable: true })
  forLandlordSince: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  landlordApprovedAt: Date | null;

  /** The landlord sent it back to the agent, or said not to list it. */
  @Column({ type: 'timestamptz', nullable: true })
  sentBackAt: Date | null;

  /** What the landlord ticked as wrong: rent, photos, details. */
  @Column({ type: 'text', array: true, nullable: true })
  sentBackAbout: string[] | null;

  @Column({ type: 'text', nullable: true })
  sentBackNote: string | null;

  @Column({ type: 'int', default: 0 })
  landlordNudges: number;

  /** The agent whose listing the landlord made their own, and when. */
  @Column({ type: 'uuid', nullable: true })
  takenFromId: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  takenAt: Date | null;

  /** Sent, but its landlord's ID is still being checked. It goes on by itself after that. */
  @Column({ type: 'timestamptz', nullable: true })
  forIdCheckSince: Date | null;

  /** The landlord asked TuCasa to list it for them, and who will show it. */
  @Column({ type: 'jsonb', nullable: true })
  listForMe: ListForMe | null;

  /** Who from TuCasa filled it in, and when they finished. */
  @Column({ type: 'uuid', nullable: true })
  filledById: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  filledAt: Date | null;

  /** Filled in and checked. It goes live once its landlord says yes. */
  @Column({ type: 'timestamptz', nullable: true })
  forYesSince: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  yesTextedAt: Date | null;

  /** How the landlord said it: on the site, by text, or on a call. */
  @Column({ type: 'varchar', length: 10, nullable: true })
  yesHow: 'site' | 'text' | 'call' | null;

  /** What showed the landlord owns it, photographed at the visit. */
  @Column({ type: 'jsonb', nullable: true })
  papers: HomePapers | null;

  /** The gate moved on a home TuCasa already checked. Tenants see the old spot until Ops looks. */
  @Column({ type: 'jsonb', nullable: true })
  newPin: NewPin | null;

  /** Where the pin was when TuCasa last checked it. */
  @Column({ type: 'jsonb', nullable: true })
  checkedPin: Pin | null;

  @Column({ type: 'jsonb', nullable: true })
  newAddress: NewAddress | null;

  @Column({ type: 'jsonb', nullable: true })
  newPhotos: NewPhotos | null;

  /** Its landlord changed the address, pin, photos or rooms after TuCasa filled it in, so a yes sends it to staff first. */
  @Column({ type: 'timestamptz', nullable: true })
  editedAfterFillAt: Date | null;

  /** What its landlord says about light, heavy rain and water. Tenants read it through /properties/:id/living. */
  @Column({ type: 'jsonb', nullable: true })
  living: Living | null;

  /** What its agent wants to change while it's live, waiting for the landlord. */
  @Column({ type: 'jsonb', nullable: true })
  agentChange: AgentChange | null;

  /** This home's own service fee, below the usual one. The Head of ops agreed to it. */
  @Column({ type: 'numeric', precision: 5, scale: 2, nullable: true, transformer: { to: (v?: number | null) => v, from: (v: string | null) => (v == null ? null : Number(v)) } })
  ownFeePct: number | null;

  @Column({ type: 'text', nullable: true })
  ownFeeWhy: string | null;

  @Column({ type: 'uuid', nullable: true })
  ownFeeById: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  ownFeeAt: Date | null;

  /** Deleted by its landlord: gone from every list, kept for past bookings. */
  @Column({ type: 'timestamptz', nullable: true })
  removedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
