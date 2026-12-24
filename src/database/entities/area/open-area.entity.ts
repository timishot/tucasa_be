import { Column, Entity, PrimaryColumn } from 'typeorm';

/** Where landlords can list homes. Pausing stops new listings; homes already live stay live. */
@Entity('open_areas')
export class OpenArea {
  /** "ile-ife" */
  @PrimaryColumn({ type: 'varchar', length: 60 })
  id: string;

  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Column({ type: 'varchar', length: 60 })
  state: string;

  /** Neighbourhoods tenants can search. */
  @Column({ type: 'text', array: true, default: '{}' })
  places: string[];

  /** The area is the whole state, like Lagos. */
  @Column({ default: false })
  wholeState: boolean;

  @Column({ default: false })
  paused: boolean;

  /** Naira. Also the most that comes off a tenant's service fee here. */
  @Column({ type: 'int', default: 5000 })
  maxInspectionFee: number;

  @Column({ type: 'timestamptz', default: () => 'now()' })
  openedAt: Date;
}
