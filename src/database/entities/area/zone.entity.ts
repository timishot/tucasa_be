import { Column, Entity, PrimaryColumn } from 'typeorm';

/** A part of the country one Ops team covers. A city is one zone until it's split, like Lagos. */
@Entity('zones')
export class Zone {
  /** "lagos-mainland" */
  @PrimaryColumn({ type: 'varchar', length: 60 })
  id: string;

  /** "Lagos, Mainland" */
  @Column({ type: 'varchar', length: 80 })
  name: string;

  @Column({ type: 'varchar', length: 60 })
  city: string;

  @Column({ type: 'varchar', length: 60 })
  state: string;

  /** Names in an address that put a home here. */
  @Column({ type: 'text', array: true, default: '{}' })
  places: string[];

  /** Takes homes in the state that no other zone's places match. */
  @Column({ default: false })
  restOfState: boolean;

  @Column({ type: 'int', default: 0 })
  position: number;
}
