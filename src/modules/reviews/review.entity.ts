import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** A tenant's review of a home they rented on TuCasa. One per booking. */
@Entity('review')
@Index(['propertyId'])
export class Review {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index({ unique: true })
  @Column('uuid')
  bookingId: string;

  @Column('uuid')
  propertyId: string;

  @Column('uuid')
  tenantUserId: string;

  /** 1 to 5. */
  @Column('smallint')
  rating: number;

  @Column('smallint')
  cleanliness: number;

  @Column('smallint')
  accuracy: number;

  @Column('smallint')
  responsiveness: number;

  @Column('smallint')
  value: number;

  @Column({ length: 2000 })
  body: string;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  reply: string | null;

  @Column({ type: 'timestamp', nullable: true })
  repliedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}
