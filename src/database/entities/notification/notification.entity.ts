import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn, Unique } from 'typeorm';
import { Users } from '@database/entities/auth/user.entity';

/** One line on someone's Notifications page. The words are kept as they were when it happened. */
@Entity('notifications')
@Unique('UQ_notifications_user_key', ['userId', 'key'])
@Index('IDX_notifications_user_newest', ['userId', 'createdAt'])
export class Notification {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  userId: string;

  @ManyToOne(() => Users, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  user?: Users;

  /** What it's about ("answered:<booking>"), so the same thing is never listed twice. */
  @Column({ type: 'varchar', length: 120 })
  key: string;

  /** Who it came from; null means TuCasa. */
  @Column({ type: 'varchar', length: 160, nullable: true })
  fromName: string | null;

  @Column({ type: 'text' })
  text: string;

  @Column({ type: 'varchar', length: 60, nullable: true })
  linkLabel: string | null;

  /** A page on our own site, starting with "/". */
  @Column({ type: 'varchar', length: 300, nullable: true })
  href: string | null;

  /** False when they turned this kind off in the app but still want it by email or text. */
  @Column({ type: 'boolean', default: true })
  inApp: boolean;

  @Column({ type: 'timestamptz', nullable: true })
  readAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;
}
