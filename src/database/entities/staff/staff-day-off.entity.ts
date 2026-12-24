import { Column, Entity, PrimaryGeneratedColumn, Unique } from 'typeorm';

/** A day with no home checks: for one person, one zone, or everyone when both are empty. */
@Entity('staff_days_off')
@Unique('UQ_staff_days_off', ['day', 'userId', 'zoneId'])
export class StaffDayOff {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'date' })
  day: string;

  @Column({ type: 'uuid', nullable: true })
  userId: string | null;

  @Column({ type: 'varchar', length: 60, nullable: true })
  zoneId: string | null;
}
