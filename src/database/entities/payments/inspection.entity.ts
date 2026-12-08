import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Booking } from '@entities/booking/booking.entity';


export enum InspectionStatus {
  NOT_STARTED = 'NOT_STARTED',
  IN_PROGRESS = 'IN_PROGRESS',
  ACCEPTED = 'ACCEPTED',
  DISPUTED = 'DISPUTED',
  REJECTED = 'REJECTED',
  EXPIRED_PENDING_REVIEW = 'EXPIRED_PENDING_REVIEW',
}

@Entity('inspections')
@Index(['bookingId'], { unique: true })
@Index(['status'])
export class Inspection {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  bookingId: string;

  @ManyToOne(() => Booking)
  @JoinColumn({ name: 'bookingId' })
  booking: Booking;

  @Column({
    type: 'enum',
    enum: InspectionStatus,
    default: InspectionStatus.NOT_STARTED,
  })
  status: InspectionStatus;

  @Column({ type: 'timestamp', nullable: true })
  handoverAt: Date;

  @Column({ type: 'timestamp', nullable: true })
  inspectionDeadline: Date;

  @Column({ type: 'text', nullable: true })
  report: string;

  @Column({ type: 'jsonb', nullable: true })
  evidence: Record<string, any>;

  @Column({ type: 'timestamp', nullable: true })
  completedAt: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
