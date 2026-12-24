import type { AskForAreaDto } from '@/common/dto/search.dto';
import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { Users } from '@database/entities';
import { CityRequest } from '@entities/search/city-request.entity';
import { CITIES, cityName, type City } from './cities';
import { OpenArea } from '@entities/area/open-area.entity';
import { onSite } from '../properties/on-site';

const HOUR = 3_600_000;
/** Enough for anyone, too few to fill the table with made-up addresses. */
const ASKS_AN_HOUR = 5;

/** The cities on TuCasa with how many homes each has, and who is waiting for the next ones. */
@Injectable()
export class CitiesService {
  private readonly asks = new Map<string, number[]>();

  constructor(@InjectRepository(CityRequest) private readonly requests: Repository<CityRequest>) {}

  /** Ours, plus whatever staff opened in Settings since. */
  private async all(): Promise<City[]> {
    const areas = await this.requests.manager.find(OpenArea, { order: { openedAt: 'ASC' } });
    const known = CITIES.map((c) => ({ ...c, open: c.open || areas.some((a) => a.name === c.name) }));
    const added = areas.filter((a) => !CITIES.some((c) => c.name === a.name)).map((a) => ({ id: a.id, name: a.name, areas: a.places.slice(0, 5).join(', ') || a.state, open: true }));
    return [...known.filter((c) => c.open), ...added, ...known.filter((c) => !c.open)];
  }

  async list(user?: Users | null) {
    const cities = await this.all();
    const open = cities.filter((c) => c.open).map((c) => c.id);
    const counts: { id: string; homes: number; from: string | null }[] = await this.requests.query(
      `SELECT c."id", count(p."id")::int AS "homes", min(NULLIF(p."price", 0)) AS "from"
         FROM unnest($1::text[], $2::text[]) AS c("id", "name")
         LEFT JOIN "property" p ON ${onSite()} AND concat_ws(' ', p."lga", p."state", p."address") ILIKE '%' || c."name" || '%'
        GROUP BY 1`,
      [open, cities.filter((c) => c.open).map((c) => c.name)],
    );
    const asked = user ? (await this.requests.findBy({ email: user.email.toLowerCase() })).map((r) => r.city) : [];
    return cities.map((c) => {
      const n = counts.find((x) => x.id === c.id);
      return { ...c, partOf: c.partOf ?? null, homes: n?.homes ?? 0, from: n?.from ? Number(n.from) : null, asked: asked.includes(c.name) };
    });
  }

  /** "Tell me when it opens". Asking twice is fine. */
  async ask(dto: { city: string; email?: string }, sender: string, user?: Users | null): Promise<{ city: string }> {
    const email = (user?.email ?? dto.email)?.toLowerCase();
    if (!email) throw new BadRequestException('Type your email address so we can tell you.');
    const city = cityName(dto.city);
    if ((await this.all()).some((c) => c.open && c.name === city)) throw new BadRequestException(`TuCasa is already in ${city}.`);
    this.limit(user?.id ?? sender);
    await this.requests.createQueryBuilder().insert().values({ city, email, userId: user?.id ?? null }).orIgnore().execute();
    return { city };
  }

  /** A landlord has homes in a place we haven't opened. Asked once for each place. */
  async askForHomes(dto: AskForAreaDto, user: Users): Promise<{ city: string; askedAt: Date }> {
    const email = user.email.toLowerCase();
    const city = cityName(dto.city);
    const open: { name: string }[] = await this.requests.query(
      `SELECT "name" FROM "open_areas" WHERE NOT "paused" AND (lower("name") = lower($1) OR ("wholeState" AND lower("state") = lower($2)))`,
      [city, dto.state],
    );
    if (open.length) throw new BadRequestException({ code: 'AREA_OPEN', message: `TuCasa is already open in ${open[0].name}. Go back and pick it.` });
    const before = await this.requests.findOneBy({ city, email });
    if (before?.homesRange) throw new ConflictException({ code: 'ALREADY_ASKED', message: `You've already asked for ${city}`, askedAt: before.createdAt });
    this.limit(user.id);
    // They may have asked for it as a tenant first.
    const saved = await this.requests.save({ ...(before ?? { city, email }), userId: user.id, state: dto.state, places: dto.places || null, homesRange: dto.homesRange });
    return { city, askedAt: saved.createdAt };
  }

  private limit(who: string) {
    const now = Date.now();
    for (const [k, times] of this.asks) if (times[times.length - 1] < now - HOUR) this.asks.delete(k);
    const recent = (this.asks.get(who) ?? []).filter((t) => t > now - HOUR);
    if (recent.length >= ASKS_AN_HOUR) throw new HttpException("You've asked for a few cities already. Try again in an hour.", HttpStatus.TOO_MANY_REQUESTS);
    this.asks.set(who, [...recent, now]);
  }
}
