import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { Role } from '@/common/enums/role.enum';

export { Role };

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

  @Column( {nullable:true} )
  name: string;

  // Managed by better-auth's admin plugin. Stored as varchar (not a PG enum)
  // so better-auth can write it directly.
  @Column({ type: 'varchar', default: Role.TENANT })
  role: Role;



  @Column({ nullable: true })
  dateOfBirth: Date;



  @Column({ default: false })
  banned: boolean;

  /** Set by the sign-in library once they turn on two-step login. */
  @Column({ default: false })
  twoFactorEnabled: boolean;

  /** One account each, always written with + and the country code (common/utils/phone.ts). */
  @Index('UQ_user_phoneNumber', { unique: true })
  @Column({ nullable: true })
  phoneNumber: string;



  @Column({ default: false })
  phoneNumberVerified: boolean;

  @Column({ nullable: true })
  banReason: string;

  @Column({ nullable: true })
  banExpires: Date;

  /** "Student, UNILAG". Landlords see it on requests. */
  @Column({ type: 'varchar', length: 120, nullable: true })
  occupation: string | null;

  /** A short note about the tenant. Landlords see it on requests. */
  @Column({ type: 'text', nullable: true })
  bio: string | null;

  /** "English, Yoruba". Tenants see it on a landlord's homes. */
  @Column({ type: 'varchar', length: 120, nullable: true })
  languages: string | null;

  /** JSON of which notices go by email, SMS and in the app. Null means the defaults. */
  @Column({ type: 'text', nullable: true })
  notificationPrefs: string | null;
}

export class StudentProfileResponseDto {}
