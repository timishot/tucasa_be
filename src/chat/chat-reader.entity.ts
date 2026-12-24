import { Column, Entity, PrimaryColumn } from 'typeorm';

/** How far a landlord has read a chat between their agent and a tenant. */
@Entity('chat_readers')
export class ChatReader {
  @PrimaryColumn('uuid')
  conversationId: string;

  @PrimaryColumn('uuid')
  userId: string;

  @Column({ type: 'timestamptz' })
  seenAt: Date;
}
