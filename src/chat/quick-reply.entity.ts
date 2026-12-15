import { Column, CreateDateColumn, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/** An answer a host sends often, saved so they can send it with one tap. */
@Entity('quick_reply')
@Index(['userId'])
export class QuickReply {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid')
  userId: string;

  @Column({ length: 60 })
  title: string;

  @Column({ length: 1000 })
  body: string;

  @CreateDateColumn()
  createdAt: Date;
}
