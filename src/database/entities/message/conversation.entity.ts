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
import { MarketItem } from '../marketplace/market-item.entity';
import { Users } from '@database/entities';

@Entity('conversation')
@Index(['participantOneId', 'participantTwoId', 'propertyId'], { unique: true })
@Index(['participantOneId', 'participantTwoId', 'itemId'], { unique: true })
/** Two people talking about one thing: a home, or a Marketplace item. */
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

  @Column({ type: 'uuid', nullable: true })
  propertyId: string | null;

  @ManyToOne(() => Property)
  @JoinColumn({ name: 'propertyId' })
  property: Property | null;

  @Column({ type: 'uuid', nullable: true })
  itemId: string | null;

  @ManyToOne(() => MarketItem, { onDelete: 'SET NULL' })
  @JoinColumn({ name: 'itemId' })
  item?: MarketItem | null;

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
