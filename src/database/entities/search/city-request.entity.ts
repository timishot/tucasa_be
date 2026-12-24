import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';

/** Someone wants TuCasa in a city we haven't opened yet. */
@Entity('city_requests')
@Unique('UQ_city_requests_city_email', ['city', 'email'])
export class CityRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** As we show it, "Ibadan". */
  @Column({ type: 'varchar', length: 60 })
  city: string;

  /** Lower case. */
  @Column({ type: 'varchar', length: 254 })
  email: string;

  @Column({ type: 'uuid', nullable: true })
  userId: string | null;

  /** From here down: only when a landlord asked, for homes they have there. */
  @Column({ type: 'varchar', length: 40, nullable: true })
  state: string | null;

  /** Neighbourhoods, as they typed them. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  places: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  homesRange: string | null;

  /** Staff said "Not yet". It comes back when someone else asks. */
  @Column({ type: 'timestamptz', nullable: true })
  putOffAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
