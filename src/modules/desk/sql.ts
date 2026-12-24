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

const like = (s: string) => `%${s.replace(/[%_\\]/g, '\\$&')}%`;

/** What's typed in a search box, ready for `looksLike`: each word on its own, and the phone number it could be. */
export const typedParts = (typed: string): [words: string[], phone: string | null] => {
  const words = typed.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f'\u2019]+/g, '').split(/\s+/).filter(Boolean);
  // Numbers are saved as +234803…, so the 0 people type first has to go.
  const digits = /^[\d\s()+-]+$/.test(typed) ? typed.replace(/\D/g, '') : '';
  return [words.map(like), digits.length >= 4 ? like(digits.replace(/^0/, '')) : null];
};

/**
 * SQL for "every word typed is somewhere in these", in any order, with or without accents: "yaba ngozi" finds Ngozi's
 * booking in Yaba. `words` and `phone` are where the two values of `typedParts` go. The website's lib/looksLike.ts does the same.
 */
export const looksLike = (columns: string[], words: string, phoneColumn?: string, phone?: string) =>
  `(regexp_replace(normalize(lower(concat_ws(' ', ${columns.join(', ')})), NFD), '[\\u0300-\\u036f''\\u2019]+', '', 'g') LIKE ALL(CAST(${words} AS text[]))${phoneColumn ? ` OR regexp_replace(${phoneColumn}, '\\D', '', 'g') LIKE ${phone}` : ''})`;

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

  /** Only rows that have what's typed in a search box. */
  search(typed: string | undefined, columns: string[], phoneColumn?: string): this {
    if (!typed?.trim()) return this;
    const [words, phone] = typedParts(typed);
    this.parts.push(phoneColumn ? looksLike(columns, this.value(words), phoneColumn, this.value(phone)) : looksLike(columns, this.value(words)));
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
