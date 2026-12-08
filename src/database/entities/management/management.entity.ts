// database/entities/landlord.entity.ts
import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToOne,
  OneToMany,
  JoinColumn,
  Index,
} from 'typeorm';


import { Users } from '@database/entities';
import { Landlord } from '@entities/landlord/landlord.entity';


export enum MANAGEMENT_TYPE {
  SELF= 'self',
  MANAGE = 'manage',
}

@Entity('management')
@Index(['userId'])
@Index(['type'])
export class Management {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid', unique: true })
  userId: string;

  @OneToOne(() => Users)
  @JoinColumn({ name: 'userId' })
  user: Users;

  @Column({
    type: 'enum',
    enum: MANAGEMENT_TYPE,
    default: MANAGEMENT_TYPE.SELF,
  })
  type: MANAGEMENT_TYPE;

  @OneToOne(() => Landlord, (landlord) => landlord.management)
  landlord: Landlord;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
