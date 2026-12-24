import { Column, CreateDateColumn, Entity, Index, PrimaryColumn, PrimaryGeneratedColumn } from 'typeorm';
import { ListingType } from '@entities/property/property.entity';
import type { TravelMode } from './saved-place.entity';

export const ALERT_TIMES = ['now', 'daily'] as const;
export type AlertTime = (typeof ALERT_TIMES)[number];

/** A search someone asked us to keep an eye on. New homes that match it are sent to them. */
@Entity('saved_searches')
@Index(['userId'])
export class SavedSearch {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  userId: string;

  /** What they typed. Null for homes everywhere. */
  @Column({ type: 'varchar', length: 120, nullable: true })
  place: string | null;

  /** Where that is, when we could find it on the map. */
  @Column({ type: 'double precision', nullable: true })
  latitude: number | null;

  @Column({ type: 'double precision', nullable: true })
  longitude: number | null;

  @Column({ type: 'varchar', length: 20, nullable: true })
  listingType: ListingType | null;

  @Column({ type: 'int', nullable: true })
  maxPrice: number | null;

  @Column({ type: 'smallint', nullable: true })
  minBeds: number | null;

  @Column({ default: false })
  furnished: boolean;

  /** "Within 15 min walk": both are set, or neither. */
  @Column({ type: 'varchar', length: 5, nullable: true })
  travelMode: TravelMode | null;

  @Column({ type: 'smallint', nullable: true })
  travelMinutes: number | null;

  @Column({ type: 'varchar', length: 5, default: 'now' })
  often: AlertTime;

  @Column({ default: true })
  byApp: boolean;

  @Column({ default: true })
  byEmail: boolean;

  @Column({ default: false })
  bySms: boolean;

  @Column({ default: false })
  paused: boolean;

  /** When they last looked. Homes found after this are "new". */
  @Column({ type: 'timestamptz', default: () => 'now()' })
  seenAt: Date;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}

/** A new home that matches a saved search, so nobody is told about the same one twice. */
@Entity('saved_search_homes')
export class SavedSearchHome {
  @PrimaryColumn('uuid')
  searchId: string;

  @PrimaryColumn('uuid')
  propertyId: string;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  foundAt: Date;

  /** When we told them. Null while it waits for the 7pm message. */
  @Column({ type: 'timestamptz', nullable: true })
  sentAt: Date | null;
}
