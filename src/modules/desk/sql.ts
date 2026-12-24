// modules/desk/sql.ts: small pieces the staff lists share.
import { PERSON } from '@/modules/staff/staff-items.service';

export const PAGE = 20;
export const MOST_IN_A_FILE = 10_000;

/** A person's name from a "user" row under any alias. */
export const personAs = (alias: string) => PERSON.replace(/\bu\./g, `${alias}.`);

/** What staff see of a home in a list. */
export const homeAs = (p = 'p') => `json_build_object('id', ${p}."id", 'title', ${p}."title", 'listingType', ${p}."listingType", 'address', ${p}."address", 'street', ${p}."street", 'lga', ${p}."lga", 'state', ${p}."state",
  'zoneId', ${p}."zoneId", 'status', ${p}."status", 'image', (SELECT m."imageUrls"->>0 FROM "media" m WHERE m."propertyId" = ${p}."id" LIMIT 1))`;

/** 'checked' | 'waiting' | 'rejected' | 'none': a landlord's ID is checked one way, everyone else's another. */
export const idCheckOf = (u = 'u') => `CASE WHEN ${u}."role" = 'landlord'
  THEN (SELECT CASE v."identityVerificationStatus"::text WHEN 'verified' THEN 'checked' WHEN 'pending' THEN 'waiting' WHEN 'rejected' THEN 'rejected' ELSE 'none' END
          FROM "landlord" l JOIN "landlord_verification" v ON v."landlordId" = l."id" WHERE l."userId" = ${u}."id" LIMIT 1)
  WHEN ${u}."role" = 'agent' AND EXISTS (SELECT 1 FROM "agent_profile" g WHERE g."userId" = ${u}."id" AND g."kind" = 'tucasa' AND g."status" = 'active') THEN 'checked'
  ELSE (SELECT CASE c."status" WHEN 'verified' THEN 'checked' WHEN 'pending' THEN 'waiting' WHEN 'rejected' THEN 'rejected' ELSE 'none' END FROM "identity_checks" c WHERE c."userId" = ${u}."id" LIMIT 1) END`;

export const checksAs = (u = 'u') => `json_build_object('email', ${u}."emailVerified", 'phone', COALESCE(${u}."phoneNumberVerified", false), 'identity', COALESCE(${idCheckOf(u)}, 'none'))`;

export const like = (s: string) => `%${s.trim().replace(/[%_\\]/g, '\\$&')}%`;

/** WHERE parts whose values are numbered as they're added. "?" stands for the next value. */
export class Filter {
  private readonly parts: string[] = [];
  readonly args: unknown[] = [];

  value(v: unknown): string {
    this.args.push(v);
    return `$${this.args.length}`;
  }

  and(sql: string, ...values: unknown[]): this {
    let i = 0;
    this.parts.push(`(${sql.replace(/\?/g, () => this.value(values[i++]))})`);
    return this;
  }

  get sql(): string {
    return this.parts.length ? `WHERE ${this.parts.join(' AND ')}` : '';
  }
}

const cell = (v: unknown) => {
  const s = String(v ?? '');
  // A leading = + - @ would run as a formula in a spreadsheet.
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

export const csv = (rows: unknown[][]) => rows.map((r) => r.map(cell).join(',')).join('\r\n');

export const naira = (kobo: number | string | null | undefined) => (kobo == null ? '' : (Number(kobo) / 100).toFixed(2));
export const day = (d: Date | string | null | undefined) => (!d ? '' : typeof d === 'string' ? d.slice(0, 10) : new Date(d.getTime() + 3_600_000).toISOString().slice(0, 10));

/** The first moment of this month, last month and next month in Lagos. */
export function months(now = new Date()) {
  const lagos = new Date(now.getTime() + 3_600_000);
  const at = (n: number) => new Date(Date.UTC(lagos.getUTCFullYear(), lagos.getUTCMonth() + n, 1) - 3_600_000);
  return { last: at(-1), start: at(0), next: at(1) };
}

/** Keeps to the last 7 days, this month or last month. */
export function during(f: Filter, column: string, when?: 'week' | 'month' | 'last_month') {
  if (!when) return;
  const m = months();
  if (when === 'week') f.and(`${column} >= now() - interval '7 days'`);
  else if (when === 'month') f.and(`${column} >= ?`, m.start);
  else f.and(`${column} >= ? AND ${column} < ?`, m.last, m.start);
}
