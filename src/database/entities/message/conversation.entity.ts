// database/entities/message/conversation.entity.ts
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

import { Property } from '../property/property.entity';
import { Users } from '@database/entities';

@Entity('conversation')
@Index(['participantOneId', 'participantTwoId', 'propertyId'], { unique: true })
export class Conversation {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  participantOneId: string;

  @ManyToOne(() => Users)
  @JoinColumn({ name: 'participantOneId' })
  participantOne: Users;

  @Column({ type: 'uuid' })
  participantTwoId: string;

  @ManyToOne(() => Users)
  @JoinColumn({ name: 'participantTwoId' })
  participantTwo: Users;

  @Column({ type: 'uuid' })
  propertyId: string;

  @ManyToOne(() => Property)
  @JoinColumn({ name: 'propertyId' })
  property: Property;

  @Column({ type: 'text', nullable: true })
  lastMessage: string;

  @Column({ type: 'timestamp', nullable: true })
  lastMessageAt: Date;

  @Column({ default: false })
  isActive: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
