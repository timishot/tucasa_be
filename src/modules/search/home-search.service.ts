import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import type { FindHomesDto, HomePinsDto, WantedDto } from '@/common/dto/search.dto';
import { PagedResponseDto } from '@/common/dto/paged.response.dto';
import { toPublicProperty } from '@/common/utils/public-views';
import { onSite } from '@/modules/properties/on-site';
import { PropertiesService } from '@/modules/properties/properties.service';
import { ReviewsService } from '@/modules/reviews/reviews.service';
import { CITIES } from './cities';
import { closest, hasWords, homeWords, soundsLike, wordsOf } from './place-words';
import { NEAR_KM } from './search-match';

/** A city, area, campus or street people look for, and the bigger place it's in. */
interface Known {
  name: string;
  in: string | null;
  /** Homes on TuCasa there now. */
  homes: number;
}

/** Where the homes shown are, next to what was typed. */
export interface Where {
  /**
   * typed: they're where the person asked.
   * spelling: nothing matched as typed, so it was read as `name`.
   * city: nothing is right there yet, so these are across `name`, the city it's in.
   * none: no homes. all: no place was given.
   */
  how: 'all' | 'typed' | 'spelling' | 'city' | 'none';
  name: string | null;
}

const KEEP_NAMES_MS = 60_000;
const SUGGESTED = 6;
/** Enough for a city's worth of homes on a map. */
const MOST_PINS = 5000;

/** Others get a home's pin rounded (toPublicProperty), so searching is on the rounded one: it can't give the gate away. */
const roughly = (c: 'latitude' | 'longitude') => `floor(p."${c}" * 200 + 0.5) / 200`;
const HOMES = `SELECT p."id", COALESCE(p."price", 0)::float AS "price", p."listingType"::text AS "type", COALESCE(substring(s."numberOfBedrooms" from '^[0-9]{1,3}')::int, 0) AS "beds",
    COALESCE(s."bedroomFurnished", false) AS "furnished", ${roughly('latitude')} AS "lat", ${roughly('longitude')} AS "lng", COALESCE(p."publishedAt", p."createdAt") AS "at"
  FROM "property" p LEFT JOIN "space_overview" s ON s."propertyId" = p."id"
 WHERE p."removedAt" IS NULL AND ${onSite()}`;

const ORDER = { new: '"at" DESC', cheap: 'NULLIF("price", 0) ASC NULLS LAST, "at" DESC', dear: '"price" DESC, "at" DESC' } as const;

/** Finds homes for tenants: by place, however it's spelled, then by what they want. */
@Injectable()
export class HomeSearchService {
  private names: { until: number; known: Promise<Known[]> } | null = null;

  constructor(
    private readonly ds: DataSource,
    private readonly properties: PropertiesService,
    private readonly reviews: ReviewsService,
  ) {}

  /** One page of homes, with where they are and what homes there rent for. */
  async find(q: FindHomesDto) {
    const { where, sql, args } = await this.at(q);
    const wants = this.wants(q, args);
    const from = `FROM (${sql}) h`;
    const all = wants.length ? `WHERE ${wants.map((w) => w.sql).join(' AND ')}` : '';
    const [rows, [sum]]: [{ id: string }[], { total: number; low: number | null; high: number | null }[]] = await Promise.all([
      this.ds.query(`SELECT "id" ${from} ${all} ORDER BY ${ORDER[q.sort ?? 'new']}, "id" LIMIT ${q.limit} OFFSET ${(q.page - 1) * q.limit}`, args),
      this.ds.query(
        `SELECT count(*) FILTER (WHERE ${wants.map((w) => w.sql).join(' AND ') || 'true'})::int AS "total", min(NULLIF("price", 0)) AS "low", max(NULLIF("price", 0)) AS "high" ${from}`,
        args,
      ),
    ]);
    return { ...PagedResponseDto.of(await this.cards(rows.map((r) => r.id)), sum.total, q.page, q.limit), where, prices: sum.low === null ? null : [sum.low, sum.high] };
  }

  /**
   * Where each home there is, without the rest of it. Trips are worked out in the browser, because where
   * someone is standing never leaves their device. `miss` is the one thing about a home that doesn't fit, so
   * the page can offer to drop it.
   */
  async pins(q: HomePinsDto) {
    const { where, sql, args } = await this.at(q);
    const misses = this.wants(q, args).map((w) => `CASE WHEN NOT (${w.sql}) THEN '${w.of}' END`);
    const homes: { id: string; latitude: number | null; longitude: number | null; price: number; miss: string | null }[] = await this.ds.query(
      `SELECT "id", "lat" AS "latitude", "lng" AS "longitude", "price", m[1] AS "miss" FROM (${sql}) h, LATERAL (SELECT array_remove(ARRAY[${misses.join(', ')}]::text[], NULL) AS m) x
        WHERE cardinality(m) < 2 ORDER BY "at" DESC, "id" LIMIT ${MOST_PINS}`,
      args,
    );
    return { where, homes };
  }

  /** These homes, in this order, without any that have since been let or taken down. */
  async cards(ids: string[]) {
    if (!ids.length) return [];
    const live: { id: string }[] = await this.ds.query(`SELECT p."id" FROM "property" p WHERE p."id" = ANY($1) AND p."removedAt" IS NULL AND ${onSite()}`, [ids]);
    const homes = new Map((await this.properties.withDetails(live.map((h) => h.id))).map((h) => [h.id, h]));
    const ratings = await this.reviews.ratings([...homes.values()].map((h) => h.landlordId));
    return ids.flatMap((id) => {
      const h = homes.get(id);
      return h ? [{ ...toPublicProperty(h), landlordRating: ratings.get(h.landlordId) ?? null }] : [];
    });
  }

  /** Places to offer while someone types. */
  async suggest(text: string) {
    const typed = wordsOf(text).join(' ');
    if (typed.length < 2) return [];
    const known = await this.known();
    const named = known.map((k) => ({ ...k, words: wordsOf(k.name).join(' ') }));
    let found = named.filter((k) => ` ${k.words}`.includes(` ${typed}`));
    // Still typing, so a misspelling is compared with as much of each name as has been typed.
    if (!found.length) found = named.filter((k) => typed.length > 3 && soundsLike(typed, k.words.slice(0, typed.length)));
    // "Ogbomoso" is Ogbomosho: offered once, under the city's name.
    const places = found.map((k) => (k.in && !k.homes && soundsLike(k.name, k.in) ? (named.find((c) => c.name === k.in) ?? k) : k));
    return [...new Map(places.map((k) => [k.words, k])).values()]
      .sort((a, b) => Number(b.words.startsWith(typed)) - Number(a.words.startsWith(typed)) || b.homes - a.homes || a.name.localeCompare(b.name))
      .slice(0, SUGGESTED)
      .map(({ name, in: city, homes }) => ({ name, in: city, homes }));
  }

  /** Homes in the place asked for, before what they want in one. */
  private async at(q: WantedDto): Promise<{ where: Where; sql: string; args: unknown[] }> {
    const words = wordsOf(q.q);
    if (!words.length) return { where: { how: 'all', name: null }, sql: HOMES, args: [] };
    const typed = q.q!.trim();
    const here = (how: Where['how'], name: string, w: string[], point = false) => {
      const args: unknown[] = w.map((x) => `% ${x}%`);
      let sql = w.map((_, i) => `${homeWords()} LIKE $${i + 1}`).join(' AND ');
      if (point && q.lat != null && q.lng != null) {
        args.push(q.lat, q.lng);
        const [lat, lng] = [`$${args.length - 1}::float`, `$${args.length}::float`];
        sql = `(${sql}) OR 12742 * asin(sqrt(sin(radians(${roughly('latitude')} - ${lat}) / 2) ^ 2 + cos(radians(${lat})) * cos(radians(${roughly('latitude')})) * sin(radians(${roughly('longitude')} - ${lng}) / 2) ^ 2)) <= ${NEAR_KM}`;
      }
      return { where: { how, name }, sql: `${HOMES} AND (${sql})`, args };
    };
    const any = async (x: { sql: string; args: unknown[] }) => ((await this.ds.query(`SELECT 1 FROM (${x.sql}) h LIMIT 1`, x.args)) as unknown[]).length > 0;

    const asTyped = here('typed', typed, words, true);
    if (await any(asTyped)) return asTyped;

    const known = await this.known();
    const place = closest(typed, known, (k) => k.name);
    const spelled = place ? place.name : this.respell(words, known);
    if (spelled && wordsOf(spelled).join() !== words.join()) {
      const x = here('spelling', spelled, wordsOf(spelled));
      if (await any(x)) return x;
    }
    // "12 Bolorunduro Street, Akure": the most exact place we know in there.
    const inside = known.filter((k) => wordsOf(k.name).every((w) => words.includes(w))).sort((a, b) => b.homes - a.homes || b.name.length - a.name.length)[0];
    for (const name of [place?.in, inside?.name, inside?.in]) {
      if (!name) continue;
      const x = here(soundsLike(name, typed) ? 'spelling' : 'city', name, wordsOf(name));
      if (await any(x)) return x;
    }
    return { ...asTyped, where: { how: 'none', name: spelled ?? typed } };
  }

  /** "yabba lagos" → "Yaba Lagos". Null when no word was close to one we know. */
  private respell(words: string[], known: Known[]): string | null {
    const all = [...new Set(known.flatMap((k) => wordsOf(k.name)))];
    const read = words.map((w) => (all.some((a) => a.startsWith(w)) ? w : (closest(w, all, (a) => a) ?? w)));
    return read.join() === words.join() ? null : read.map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
  }

  /** Each thing they want as SQL on a home, adding its value to the arguments. */
  private wants(q: WantedDto, args: unknown[]) {
    const is = (of: string, value: unknown, sql: (n: string) => string) => (value ? [{ of, sql: sql(`$${args.push(value)}`) }] : []);
    return [
      ...is('price', q.maxPrice, (n) => `("price" > 0 AND "price" <= ${n}::float)`),
      ...is('type', q.type, (n) => `"type" = ${n}`),
      ...is('beds', q.minBeds, (n) => `"beds" >= ${n}::int`),
      ...(q.furnished ? [{ of: 'furnished', sql: '"furnished"' }] : []),
    ];
  }

  /** Every place we know by name, with how many homes it has. Read again once a minute. */
  private known(): Promise<Known[]> {
    if (this.names && this.names.until > Date.now()) return this.names.known;
    const known = this.readNames();
    this.names = { until: Date.now() + KEEP_NAMES_MS, known };
    known.catch(() => (this.names = null));
    return known;
  }

  private async readNames(): Promise<Known[]> {
    const [areas, homes]: [{ name: string; state: string; places: string[] }[], { words: string; lga: string | null; state: string | null; nearby: { name: string }[] | null }[]] = await Promise.all([
      this.ds.query(`SELECT "name", "state", "places" FROM "open_areas" UNION ALL SELECT "city", "state", "places" FROM "zones"`),
      this.ds.query(`SELECT ${homeWords()} AS "words", p."lga", p."state", p."nearby" FROM "property" p WHERE p."removedAt" IS NULL AND ${onSite()}`),
    ]);
    const all = [
      ...areas.map((a) => ({ name: a.name, in: a.state })),
      ...CITIES.filter((c) => c.open).map((c) => ({ name: c.name, in: null })),
      ...areas.flatMap((a) => a.places.map((name) => ({ name, in: a.name }))),
      ...homes.flatMap((h) => [...(h.lga ? [{ name: h.lga, in: h.state }] : []), ...(h.state ? [{ name: h.state, in: null }] : []), ...(h.nearby ?? []).map((n) => ({ name: n.name, in: h.lga }))]),
    ];
    const one = new Map<string, Known>();
    for (const k of all) {
      const words = wordsOf(k.name);
      if (!words.length || one.has(words.join(' '))) continue;
      // Lagos is in Lagos: said once.
      const city = k.in && wordsOf(k.in).join() !== words.join() ? k.in : null;
      one.set(words.join(' '), { name: k.name, in: city, homes: homes.filter((h) => hasWords(h.words, words)).length });
    }
    return [...one.values()];
  }
}
