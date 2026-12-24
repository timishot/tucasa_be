import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, IsNull } from 'typeorm';
import { OpenArea } from '@entities/area/open-area.entity';
import { Zone } from '@entities/area/zone.entity';
import { CityRequest } from '@entities/search/city-request.entity';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { siteUrl } from '@/common/utils/site';
import { MailService } from '@/modules/mail/mail.service';
import { StaffService } from '@/modules/staff/staff.service';
import { areaOf, zoneOf } from '@/modules/staff/zones';
import { feeChoices } from '@/modules/viewings/viewing-rules';
import type { EditAreaDto, OpenAreaDto } from './staff-team.dto';

const tidy = (places: string[]) => [...new Set(places.map((p) => p.trim()).filter(Boolean))];
const naira = (n: number) => `₦${n.toLocaleString('en-NG')}`;

/** Where landlords can list homes, and where people want us next. */
@Injectable()
export class AreasService {
  constructor(
    private readonly ds: DataSource,
    private readonly staff: StaffService,
    private readonly mail: MailService,
  ) {}

  async list() {
    const [areas, homes, asks] = await Promise.all([
      this.staff.allAreas(),
      this.ds.query(`SELECT "landlordId", "address", "street", "lga", "state" FROM "property" WHERE "status" = 'published' AND "removedAt" IS NULL`) as Promise<{ landlordId: string; address: string; street: string; lga: string; state: string }[]>,
      this.ds.query(
        `SELECT "city" AS "name", max("state") AS "state",
                count(*) FILTER (WHERE "homesRange" IS NOT NULL)::int AS "landlords",
                count(*) FILTER (WHERE "homesRange" IS NULL)::int AS "tenants",
                coalesce(sum(substring("homesRange" from '^[0-9]+')::int), 0)::int AS "homes",
                min("createdAt") AS "firstAskedAt",
                array_remove(array_agg(DISTINCT "places"), NULL) AS "places"
           FROM "city_requests" GROUP BY "city"
         HAVING bool_or("putOffAt" IS NULL)
          ORDER BY "landlords" DESC, "tenants" DESC, "firstAskedAt"`,
      ) as Promise<{ name: string; state: string | null; landlords: number; tenants: number; homes: number; firstAskedAt: Date; places: string[] }[]>,
    ]);
    const live = new Map<string, { homes: number; landlords: Set<string> }>();
    for (const h of homes) {
      const id = areaOf(h, areas)?.id;
      if (!id) continue;
      const at = live.get(id) ?? { homes: 0, landlords: new Set<string>() };
      at.homes++;
      at.landlords.add(h.landlordId);
      live.set(id, at);
    }
    const isOpen = (name: string) => areas.some((a) => a.name.toLowerCase() === name.toLowerCase());
    return {
      areas: areas.map((a) => ({ ...a, homes: live.get(a.id)?.homes ?? 0, landlords: live.get(a.id)?.landlords.size ?? 0, feeChoices: feeChoices(a.maxInspectionFee) })),
      asked: asks.filter((a) => !isOpen(a.name)).map(({ places, ...a }) => ({ ...a, places: tidy(places.flatMap((p) => p.split(','))).slice(0, 20) })),
    };
  }

  /** Opens it, gives it a zone if no team covers it yet, and tells everyone who asked. */
  async open(me: StaffMember, dto: OpenAreaDto) {
    const name = dto.name.trim();
    const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    if (!id) throw new BadRequestException('Type the name of the area');
    const [areas, zones] = await Promise.all([this.staff.allAreas(), this.staff.allZones()]);
    if (areas.some((a) => a.id === id)) throw new ConflictException(`${name} is already on the list`);
    const places = tidy(dto.places);
    const home = { address: [name, ...places].join(' '), state: dto.state };
    const covered = zoneOf(home, zones);
    await this.ds.transaction(async (em) => {
      await em.insert(OpenArea, { id, name, state: dto.state, places, maxInspectionFee: 5000 });
      if (!covered) {
        const first = !zones.some((z) => z.state === dto.state);
        await em.insert(Zone, { id, name, city: name, state: dto.state, places: tidy([name, ...places]), restOfState: first, position: Math.max(0, ...zones.map((z) => z.position)) + 1 });
      }
    });
    if (!covered) await this.staff.placeHomes(true);
    await this.staff.log(me, { did: `Opened ${name}, ${dto.state}`, itemType: 'area', itemId: id, item: name });
    const told = await this.tell(name);
    return { ...(await this.list()), told };
  }

  async edit(me: StaffMember, id: string, dto: EditAreaDto) {
    const repo = this.ds.getRepository(OpenArea);
    const area = await repo.findOneBy({ id });
    if (!area) throw new NotFoundException('Area not found');
    const did: string[] = [];
    if (dto.paused !== undefined && dto.paused !== area.paused) did.push(dto.paused ? `Paused new listings in ${area.name}` : `Opened ${area.name} again`);
    if (dto.maxInspectionFee && dto.maxInspectionFee !== area.maxInspectionFee) did.push(`Changed the highest inspection fee in ${area.name} from ${naira(area.maxInspectionFee)} to ${naira(dto.maxInspectionFee)}`);
    const places = dto.places && tidy(dto.places);
    if (places && places.join() !== area.places.join()) did.push(`Changed the neighbourhoods in ${area.name}`);
    await repo.update(id, { ...(dto.paused !== undefined && { paused: dto.paused }), ...(dto.maxInspectionFee && { maxInspectionFee: dto.maxInspectionFee }), ...(places && { places }) });
    for (const line of did) await this.staff.log(me, { did: line, itemType: 'area', itemId: id, item: area.name });
    return this.list();
  }

  /** "Not yet": off the list until someone else asks. */
  async putOff(me: StaffMember, name: string) {
    const { affected } = await this.ds.getRepository(CityRequest).update({ city: name, putOffAt: IsNull() }, { putOffAt: new Date() });
    if (!affected) throw new NotFoundException('Nobody is waiting for that area');
    await this.staff.log(me, { did: `Said not yet to ${name}`, itemType: 'area', item: name });
    return this.list();
  }

  private async tell(name: string): Promise<number> {
    const asked = await this.ds.getRepository(CityRequest).createQueryBuilder('r').where('lower(r.city) = lower(:name)', { name }).getMany();
    void (async () => {
      for (const r of asked) {
        const landlord = !!r.homesRange;
        await this.mail
          .sendAgentNotice(
            r.email,
            `TuCasa is open in ${name}`,
            [landlord ? `You asked us to open in ${name}, and you can list your homes there now. Any draft you saved there can go to TuCasa too.` : `You asked us to tell you when TuCasa opens in ${name}. It's open now.`],
            landlord ? { url: `${siteUrl()}/landlord/listings`, label: 'Go to my properties' } : { url: `${siteUrl()}/tenant`, label: 'See homes' },
          )
          .catch(() => undefined);
      }
    })();
    return asked.length;
  }
}
