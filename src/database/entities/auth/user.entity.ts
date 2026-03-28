import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';

// export enum Plan {
//   FREE = 'free',
//   SOLO = 'solo',
//   SQUAD = 'squad',
// }

@Entity('user')
@Unique(['email'])
@Index('INDEX_USER_EMAIL', ['email'])
@Index('INDEX_USER_NAME', ['name'])
@Index('INDEX_USER_EMAIL_NAME', ['email', 'name'])
export class Users {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;

  @Column({ nullable: true })
  firstName: string;

  @Column({ nullable: true })
  lastName: string;

  @Column()
  email: string;

  @Column({ default: false })
  emailVerified: boolean;

  @Column({ default: '' })
  image: string;

  @Column()
  name: string;

  @Column()
  role: string;

  // @Column({ type: 'enum', enum: Plan, default: Plan.FREE })
  // plan: Plan;

  @Column({ default: false })
  banned: boolean;

  @Column({ nullable: true })
  phoneNumber: string;

  @Column({ default: false })
  phoneNumberVerified: boolean;

  @Column({ nullable: true })
  banReason: string;

  @Column({ nullable: true })
  banExpires: Date;
}

export class StudentProfileResponseDto {}
