import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** The three moments a tenant is asked: after an inspection, after the first month, and as each year ends. */
export const REVIEW_KINDS = ['visit', 'month', 'year'] as const;
export type ReviewKind = (typeof REVIEW_KINDS)[number];

/** A tenant's review of a visit or a stay. It counts towards the landlord's rating across all their homes. */
@Entity('review')
@Index('IDX_review_propertyId', ['propertyId'])
@Index('IDX_review_tenantUserId', ['tenantUserId'])
@Index('UQ_review_stay', ['bookingId', 'kind'], { unique: true, where: '"viewingId" IS NULL' })
@Index('UQ_review_viewing', ['viewingId'], { unique: true, where: '"viewingId" IS NOT NULL' })
export class Review {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 10, default: 'month' })
  kind: ReviewKind;

  @Column('uuid')
  bookingId: string;

  /** Set when it's about an inspection. */
  @Column({ type: 'uuid', nullable: true })
  viewingId: string | null;

  @Column('uuid')
  propertyId: string;

  @Column('uuid')
  tenantUserId: string;

  /** Every score is 1 to 5. This one is how it was overall. */
  @Column('smallint')
  rating: number;

  /** The home matches the photos. */
  @Column('smallint')
  accuracy: number;

  /** Answers messages quickly or, after a visit, answered their questions. */
  @Column('smallint')
  responsiveness: number;

  /** Came on time. Only asked after a visit. */
  @Column({ type: 'smallint', nullable: true })
  punctuality: number | null;

  /** Fixes things quickly. Only asked once they live there. */
  @Column({ type: 'smallint', nullable: true })
  repairs: number | null;

  /** What it's like to live there. Only asked once they do, and only ever shown added up with other tenants' answers. */
  @Column({ type: 'varchar', length: 10, nullable: true })
  light: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  rain: string | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  water: string | null;

  /** Coming home after dark. */
  @Column({ type: 'varchar', length: 10, nullable: true })
  safe: string | null;

  @Column({ length: 2000 })
  body: string;

  /** What they first wrote, kept when Support hides personal details. Staff only. */
  @Column({ type: 'varchar', length: 2000, nullable: true, select: false })
  originalBody: string | null;

  /** Support took it down. It no longer shows or counts. */
  @Column({ type: 'timestamptz', nullable: true })
  removedAt: Date | null;

  @Column({ type: 'varchar', length: 1000, nullable: true })
  reply: string | null;

  @Column({ type: 'timestamp', nullable: true })
  repliedAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;
}
