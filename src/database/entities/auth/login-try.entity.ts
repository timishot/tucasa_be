import { Column, Entity, Index, PrimaryColumn } from 'typeorm';

/** Written by src/lib/login-tries.ts. The email and address are scrambled, so nobody can be read from this table. */
@Entity('login_tries')
@Index('IDX_login_tries_startedAt', ['startedAt'])
export class LoginTry {
  @PrimaryColumn({ type: 'varchar', length: 64, primaryKeyConstraintName: 'PK_login_tries' })
  email: string;

  /** An internet address, or "anywhere" for all of them together. */
  @PrimaryColumn({ type: 'varchar', length: 64, primaryKeyConstraintName: 'PK_login_tries' })
  place: string;

  @Column('integer')
  tries: number;

  @Column({ type: 'timestamptz' })
  startedAt: Date;

  @Column({ type: 'timestamptz', nullable: true })
  waitUntil: Date | null;
}
