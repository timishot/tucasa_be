//
// import {
//   Entity,
//   PrimaryGeneratedColumn,
//   Column,
//   CreateDateColumn,
//   UpdateDateColumn,
//   ManyToOne,
//   OneToMany,
//   JoinColumn,
//   Index,
// } from 'typeorm';
//
// import { Property } from '../property/property.entity';
// import { Users } from '@database/entities';
//
// export enum BookingStatus {
//   PENDING = 'pending',
//   CONFIRMED = 'confirmed',
//   CANCELLED = 'cancelled',
//   COMPLETED = 'completed',
//   REJECTED = 'rejected',
//   EXPIRED = 'expired',
// }
//
// @Entity('bookings')
// @Index(['userId'])
// @Index(['propertyId'])
// @Index(['status'])
// @Index(['bookingReference'])
// export class Booking {
//   @PrimaryGeneratedColumn('uuid')
//   id: string;
//
//   @Column({ unique: true })
//   bookingReference: string;
//
//   @Column({ type: 'uuid' })
//   userId: string;
//
//   @ManyToOne(() => Users)
//   @JoinColumn({ name: 'userId' })
//   user: Users;
//
//   @Column({ type: 'uuid' })
//   propertyId: string;
//
//   @ManyToOne(() => Property, (property) => property.bookings)
//   @JoinColumn({ name: 'propertyId' })
//   property: Property;
//
//   @Column({ type: 'date' })
//   moveInDate: Date;
//
//   @Column({ type: 'int', default: 1 })
//   numberOfPeople: number;
//
//   @Column({
//     type: 'enum',
//     enum: BookingStatus,
//     default: BookingStatus.PENDING,
//   })
//   status: BookingStatus;
//
//   @Column({ type: 'text', nullable: true })
//   specialRequests: string;
//
//   @Column({ type: 'json', nullable: true })
//   documents: Array<{
//     id: string;
//     name: string;
//     type: string;
//     url: string;
//     uploadedAt: Date;
//   }>;
//
//
//   @OneToMany('Payment', 'booking')
//   payments: any[];
//
//   @Column({ type: 'timestamp', nullable: true })
//   confirmedAt: Date;
//
//   @Column({ type: 'uuid', nullable: true })
//   confirmedBy: string;
//
//   @Column({ type: 'timestamp', nullable: true })
//   cancelledAt: Date;
//
//   @Column({ type: 'text', nullable: true })
//   cancellationReason: string | null;
//
//   @CreateDateColumn()
//   createdAt: Date;
//
//   @Column({ type: 'timestamp', nullable: true })
//   completedAt: Date | null;
//
//   @UpdateDateColumn()
//   updatedAt: Date;
// }

import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  OneToMany,
  JoinColumn,
  Index,
} from 'typeorm';

import { Property } from '../property/property.entity';
import { Users } from '@database/entities';

export enum BookingStatus {
  PENDING = 'pending',
  CONFIRMED = 'confirmed',
  CANCELLED = 'cancelled',
  COMPLETED = 'completed',
  REJECTED = 'rejected',
  EXPIRED = 'expired',
}

@Entity('bookings')
@Index(['userId'])
@Index(['propertyId'])
@Index(['status'])
@Index(['bookingReference'])
@Index(['paymentWindowExpiresAt'])
export class Booking {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true })
  bookingReference: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => Users)
  @JoinColumn({ name: 'userId' })
  user: Users;

  @Column({ type: 'uuid' })
  propertyId: string;

  @ManyToOne(() => Property, (property) => property.bookings)
  @JoinColumn({ name: 'propertyId' })
  property: Property;

  @Column({ type: 'date' })
  moveInDate: Date;

  @Column({ type: 'int', default: 1 })
  numberOfPeople: number;

  @Column({
    type: 'enum',
    enum: BookingStatus,
    default: BookingStatus.PENDING,
  })
  status: BookingStatus;

  @Column({ type: 'text', nullable: true })
  specialRequests: string;

  @Column({ type: 'json', nullable: true })
  documents: Array<{
    id: string;
    name: string;
    type: string;
    url: string;
    uploadedAt: Date;
  }>;

  @OneToMany('Payment', 'booking')
  payments: any[];

  @Column({ type: 'timestamp', nullable: true })
  confirmedAt: Date;

  @Column({ type: 'uuid', nullable: true })
  confirmedBy: string;

  @Column({ type: 'timestamp', nullable: true })
  cancelledAt: Date;

  @Column({ type: 'text', nullable: true })
  cancellationReason: string | null;


  @Column({ type: 'timestamp', nullable: true })
  paymentWindowExpiresAt: Date | null;

  @CreateDateColumn()
  createdAt: Date;

  @Column({ type: 'timestamp', nullable: true })
  completedAt: Date | null;

  @UpdateDateColumn()
  updatedAt: Date;
}
