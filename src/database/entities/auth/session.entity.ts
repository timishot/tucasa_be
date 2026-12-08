import {
  Column,
  CreateDateColumn,
  Entity,
  ManyToOne,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Users } from '@database/entities';

@Entity()
export class Session {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Users)
  user: Users;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @Column()
  token: string;

  @Column({ type: 'date' })
  expiresAt: Date;

  @Column()
  ipAddress: string;

  @Column()
  userAgent: string;


  @Column({ nullable: true })
  impersonatedBy: string;
}
