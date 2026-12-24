import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export const PLACE_KINDS = ['campus', 'work', 'worship', 'family', 'other'] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

export const TRAVEL_MODES = ['walk', 'keke', 'bus', 'car'] as const;
export type TravelMode = (typeof TRAVEL_MODES)[number];

/** Somewhere a person goes often, to show how far each home is from it. Only they ever see it. */
@Entity('saved_places')
@Index(['userId'])
export class SavedPlace {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  userId: string;

  @Column({ type: 'varchar', length: 10 })
  kind: PlaceKind;

  @Column({ type: 'varchar', length: 120 })
  name: string;

  @Column('double precision')
  latitude: number;

  @Column('double precision')
  longitude: number;

  /** How they usually get there. */
  @Column({ type: 'varchar', length: 5 })
  mode: TravelMode;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
