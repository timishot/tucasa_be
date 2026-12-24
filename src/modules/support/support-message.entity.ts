import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export enum SupportTopic {
  BOOKING = 'booking',
  PAYMENT = 'payment',
  LISTING = 'listing',
  AGENT = 'agent',
  OTHER = 'other',
}

/** A message sent from the Contact us page. */
@Entity('support_message')
export class SupportMessage {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ length: 100 })
  name: string;

  @Column({ length: 200 })
  email: string;

  @Column({ type: 'enum', enum: SupportTopic, default: SupportTopic.OTHER })
  topic: SupportTopic;

  @Column({ type: 'varchar', length: 40, nullable: true })
  bookingReference: string | null;

  @Column({ type: 'text' })
  message: string;

  /** The signed-in sender, if any. */
  @Column({ type: 'uuid', nullable: true })
  userId: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  solvedAt: Date | null;

  @Column({ type: 'uuid', nullable: true })
  solvedById: string | null;

  @CreateDateColumn()
  createdAt: Date;
}

/** What was said after the first message. */
@Entity('support_replies')
@Index('IDX_support_replies_message', ['messageId', 'createdAt'])
export class SupportReply {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  messageId: string;

  /** Null when the person who asked wrote again. */
  @Column({ type: 'uuid', nullable: true })
  staffId: string | null;

  @Column({ type: 'text' })
  text: string;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
