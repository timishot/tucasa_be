import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import type { AlertsDto, SaveSearchDto } from '@/common/dto/search.dto';
import type { Users } from '@database/entities';
import { SavedSearch } from '@entities/search/saved-search.entity';
import { TwilioService } from '@/modules/twilio/twilio.service';
import { onSite } from '../properties/on-site';

export const MAX_SEARCHES = 10;

/** The searches a person saved, and how they hear about new homes. */
@Injectable()
export class SavedSearchesService {
  constructor(
    @InjectRepository(SavedSearch) private readonly searches: Repository<SavedSearch>,
    private readonly sms: TwilioService,
  ) {}

  async list(userId: string) {
    const items = await this.searches.find({ where: { userId }, order: { createdAt: 'DESC' } });
    const fresh: { searchId: string; n: number }[] = await this.searches.query(
      `SELECT h."searchId", count(*)::int AS "n"
         FROM "saved_search_homes" h
         JOIN "saved_searches" s ON s."id" = h."searchId" AND h."foundAt" > s."seenAt"
         JOIN "property" p ON p."id" = h."propertyId" AND ${onSite()}
        WHERE s."userId" = $1 GROUP BY 1`,
      [userId],
    );
    const count = new Map(fresh.map((f) => [f.searchId, f.n]));
    return { items: items.map((s) => ({ ...s, newHomes: count.get(s.id) ?? 0 })), sms: this.sms.canText };
  }

  async save(user: Users, dto: SaveSearchDto) {
    if ((await this.searches.countBy({ userId: user.id })) >= MAX_SEARCHES)
      throw new BadRequestException(`You can save ${MAX_SEARCHES} searches. Remove one on the Saved page to add another.`);
    this.checkAlerts(user, { byApp: true, byEmail: true, ...dto });
    return this.searches.save(this.searches.create({ ...dto, place: dto.place || null, userId: user.id }));
  }

  async edit(user: Users, id: string, dto: AlertsDto) {
    const search = await this.mine(user.id, id);
    this.searches.merge(search, dto);
    if (!search.paused) this.checkAlerts(user, search);
    return this.searches.save(search);
  }

  /** They opened it, so nothing in it is new any more. */
  async seen(userId: string, id: string): Promise<void> {
    await this.mine(userId, id);
    await this.searches.update({ id, userId }, { seenAt: new Date() });
  }

  async remove(userId: string, id: string): Promise<void> {
    const { affected } = await this.searches.delete({ id, userId });
    if (!affected) throw new NotFoundException('Saved search not found');
  }

  private async mine(userId: string, id: string) {
    const search = await this.searches.findOneBy({ id, userId });
    if (!search) throw new NotFoundException('Saved search not found');
    return search;
  }

  private checkAlerts(user: Users, a: Pick<AlertsDto, 'byApp' | 'byEmail' | 'bySms'>) {
    if (!a.byApp && !a.byEmail && !a.bySms) throw new BadRequestException('Pick at least one way to hear from us.');
    if (!a.bySms) return;
    if (!this.sms.canText) throw new BadRequestException("SMS isn't ready yet. Pick the app or email.");
    if (!user.phoneNumberVerified) throw new BadRequestException('Check your phone number in Settings first, so we can text you.');
  }
}
