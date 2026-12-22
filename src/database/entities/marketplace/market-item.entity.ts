import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';
import { Users } from '../auth/user.entity';

export enum ItemCategory {
  BEDS = 'beds',
  SOFAS = 'sofas',
  KITCHEN = 'kitchen',
  FRIDGES = 'fridges',
  FANS_ACS = 'fans_acs',
  DESKS = 'desks',
  OTHER = 'other',
}

export enum ItemCondition {
  LIKE_NEW = 'like_new',
  GOOD = 'good',
  FAIR = 'fair',
}

export enum ItemStatus {
  SELLING = 'selling',
  /** Promised to a buyer; they still have to meet and pay. */
  RESERVED = 'reserved',
  SOLD = 'sold',
  /** Deleted by the seller. Kept so old chats still know what they were about. */
  REMOVED = 'removed',
}

/** Something a person sells to another on Marketplace. TuCasa never handles the money. */
@Entity('market_item')
@Index(['status', 'createdAt'])
export class MarketItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index()
  @Column('uuid')
  sellerId: string;

  @ManyToOne(() => Users, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'sellerId' })
  seller?: Users;

  @Column({ type: 'varchar', length: 100 })
  title: string;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  description: string | null;

  @Column({ type: 'varchar', length: 20 })
  category: ItemCategory;

  @Column({ type: 'varchar', length: 20 })
  condition: ItemCondition;

  /** Whole naira. */
  @Column('integer')
  price: number;

  @Column({ type: 'smallint', nullable: true })
  boughtYear: number | null;

  /** In the seller's words, e.g. "210 × 90 cm". */
  @Column({ type: 'varchar', length: 60, nullable: true })
  size: string | null;

  @Column({ default: false })
  canDeliver: boolean;

  /** What the seller charges to deliver, in whole naira. Null when they haven't said. */
  @Column({ type: 'integer', nullable: true })
  deliveryFee: number | null;

  @Column({ type: 'varchar', length: 60 })
  area: string;

  @Column({ type: 'varchar', length: 40 })
  city: string;

  @Column('text', { array: true })
  photos: string[];

  @Column({ type: 'varchar', length: 20, default: ItemStatus.SELLING })
  status: ItemStatus;

  // Set while reserved, and kept once sold.
  @Column({ type: 'uuid', nullable: true })
  buyerId: string | null;

  @ManyToOne(() => Users, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'buyerId' })
  buyer?: Users | null;

  @Column({ type: 'integer', nullable: true })
  agreedPrice: number | null;

  @Column({ type: 'timestamptz', nullable: true })
  reservedAt: Date | null;

  @Column({ type: 'timestamptz', nullable: true })
  meetAt: Date | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  meetPlace: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  soldAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
