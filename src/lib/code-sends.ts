import { createHmac } from 'node:crypto';
import type { Pool } from 'pg';

const LASTS = { hour: 60 * 60_000, day: 24 * 60 * 60_000 };

/** How many codes one person, number or internet address may ask for. Kept beside the wrong tries, in "login_tries". */
export class CodeSends {
  constructor(
    private readonly pool: Pool,
    private readonly secret: string,
  ) {}

  /** Counts one more. Seconds to wait if that's over the limit, or 0 if it may be sent. */
  async take(who: string, most: number, per: keyof typeof LASTS): Promise<number> {
    const now = new Date();
    // One statement, so many sent at the same moment are all counted.
    const { rows } = await this.pool.query<{ tries: number; startedAt: Date }>(
      `INSERT INTO "login_tries" AS t ("email", "place", "tries", "startedAt") VALUES ($1, $2, 1, $3)
       ON CONFLICT ("email", "place") DO UPDATE SET
         "tries" = CASE WHEN t."startedAt" <= $4 THEN 1 ELSE t."tries" + 1 END,
         "startedAt" = CASE WHEN t."startedAt" <= $4 THEN $3 ELSE t."startedAt" END
       RETURNING "tries", "startedAt"`,
      [createHmac('sha256', this.secret).update(`code-sends:${who}`).digest('hex'), per, now, new Date(now.getTime() - LASTS[per])],
    );
    const [{ tries, startedAt }] = rows;
    return tries > most ? Math.max(1, Math.ceil((startedAt.getTime() + LASTS[per] - now.getTime()) / 1000)) : 0;
  }
}
