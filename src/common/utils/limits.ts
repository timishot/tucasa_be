import { HttpException, HttpStatus } from '@nestjs/common';
import type { DataSource } from 'typeorm';
import { CodeSends } from '@/lib/code-sends';

type Db = Pick<DataSource, 'query'>;

/** Counts one more of something, in the database. False once that's over the limit. */
export async function within(db: Db, who: string, most: number, per: 'hour' | 'day', amount = 1): Promise<boolean> {
  const pool = { query: async (sql: string, args: unknown[]) => ({ rows: await db.query(sql, args) }) };
  return !(await new CodeSends(pool as never, process.env.BETTER_AUTH_SECRET ?? '').take(who, most, per, amount));
}

/** The same, but stops the request with this message. */
export async function limit(db: Db, who: string, most: number, per: 'hour' | 'day', message: string, amount = 1): Promise<void> {
  if (!(await within(db, who, most, per, amount))) throw new HttpException({ code: 'TOO_MANY', message }, HttpStatus.TOO_MANY_REQUESTS);
}
