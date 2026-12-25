import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from 'typeorm';
import { Property } from '@entities/property/property.entity';
import { Review } from '@entities/review/review.entity';
import type { Topic } from '@/modules/living/living-rules';

/** changed: the landlord's new answer fits. kept: Support left both answers up. */
export type MismatchDecision = 'changed' | 'kept';

/** A tenant found light, heavy rain or water worse than the landlord of that home says. Support closes it. */
@Entity('living_mismatches')
@Index('UQ_living_mismatches_open', ['propertyId', 'topic'], { unique: true, where: '"decidedAt" IS NULL' })
export class LivingMismatch {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  propertyId: string;

  @ManyToOne(() => Property, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'propertyId' })
  property?: Property;

  @Column({ type: 'varchar', length: 10 })
  topic: Topic;

  @Column('uuid')
  reviewId: string;

  @ManyToOne(() => Review, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'reviewId' })
  review?: Review;

  @Column({ type: 'varchar', length: 10 })
  landlordSaid: string;

  @Column({ type: 'timestamptz' })
  landlordSaidAt: Date;

  @Column({ type: 'varchar', length: 10 })
  tenantSaid: string;

  /** When Support last asked the landlord to look at their answer. */
  @Column({ type: 'timestamptz', nullable: true })
  askedAt: Date | null;

  @Column({ type: 'varchar', length: 10, nullable: true })
  decision: MismatchDecision | null;

  @Column({ type: 'timestamptz', nullable: true })
  decidedAt: Date | null;

  /** Empty when the landlord's new answer closed it. */
  @Column({ type: 'uuid', nullable: true })
  decidedBy: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
