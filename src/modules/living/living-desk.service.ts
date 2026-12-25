import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, IsNull, Not } from 'typeorm';
import type { Users } from '@database/entities';
import { LivingMismatch } from '@entities/living/living-mismatch.entity';
import { Warning } from '@entities/message/message-report.entity';
import { Property } from '@entities/property/property.entity';
import { OPEN_VISIT, SiteVisit, SiteVisitStatus } from '@entities/site-visit/site-visit.entity';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { personName } from '@/common/utils/format';
import { homeView } from '@/modules/agents/home-people.service';
import { theHome } from '@/modules/notifications/notification-words';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import { VisitDeskService } from '@/modules/site-visits/visit-desk.service';
import { StaffService } from '@/modules/staff/staff.service';
import { topicWords } from './living-rules';
import { LivingService } from './living.service';

const DAY_MS = 86_400_000;
const WITH_HOME = { property: { landlord: { user: true } } };

/** Support compares what a tenant and a landlord said about the same home. Nobody is told who the tenant is. */
@Injectable()
export class LivingDeskService {
  constructor(
    private readonly ds: DataSource,
    private readonly living: LivingService,
    private readonly notifications: NotificationsService,
    private readonly staff: StaffService,
    private readonly visits: VisitDeskService,
  ) {}

  private get repo() {
    return this.ds.getRepository(LivingMismatch);
  }

  /** What's waiting, oldest first, or what's closed, newest first. */
  async list(closed: boolean, zones: string[] | null) {
    const rows = await this.repo.find({
      where: { decidedAt: closed ? Not(IsNull()) : IsNull(), ...(zones && { property: { zoneId: In(zones) } }) },
      relations: WITH_HOME,
      order: closed ? { decidedAt: 'DESC' } : { createdAt: 'ASC' },
      take: 200,
    });
    return rows.map((m) => ({ ...this.brief(m), home: homeView(m.property) }));
  }

  private brief = (m: LivingMismatch) => ({
    id: m.id, topic: m.topic, landlordSaid: m.landlordSaid, landlordSaidAt: m.landlordSaidAt, tenantSaid: m.tenantSaid, askedAt: m.askedAt, decision: m.decision, decidedAt: m.decidedAt, createdAt: m.createdAt,
  });

  async one(id: string) {
    const m = await this.repo.findOne({ where: { id }, relations: { ...WITH_HOME, review: true } });
    if (!m) throw new NotFoundException('Not found');
    const { landlordId, landlord } = m.property!;
    const [about, seen, booked, homes, warnings, before, decidedBy, history] = await Promise.all([
      this.living.about(m.property!),
      this.lastSeen(m.propertyId),
      this.ds.getRepository(SiteVisit).findOne({ where: { propertyId: m.propertyId, status: In(OPEN_VISIT) } }),
      this.ds.getRepository(Property).countBy({ landlordId, removedAt: IsNull() }),
      this.ds.getRepository(Warning).countBy({ userId: landlord.userId }),
      this.repo.countBy({ id: Not(m.id), property: { landlordId } }),
      this.staff.person(m.decidedBy),
      this.staff.history('living', id),
    ]);
    return {
      ...this.brief(m),
      home: homeView(m.property),
      /** Which review it came from, and never whose. */
      answered: { kind: m.review!.kind, at: m.review!.createdAt },
      nearby: about.tenants[m.topic],
      visit: seen && { id: seen.id, at: seen.endedAt, by: personName((await this.staff.person(seen.staffId))?.user), checks: seen.checks ?? [], neighbour: seen.neighbour },
      /** One is already being arranged. */
      nextVisit: booked && { id: booked.id, startsAt: booked.startsAt },
      landlord: { id: landlordId, name: personName(landlord.user) ?? 'the landlord', homes, warnings, before },
      decidedBy: personName(decidedBy?.user),
      history,
    };
  }

  private lastSeen(propertyId: string) {
    return this.ds.getRepository(SiteVisit).findOne({ where: { propertyId, status: SiteVisitStatus.DONE, checks: Not(IsNull()) }, order: { endedAt: 'DESC' } });
  }

  private async open(id: string) {
    const m = await this.repo.findOne({ where: { id }, relations: WITH_HOME });
    if (!m) throw new NotFoundException('Not found');
    if (m.decidedAt) throw new ConflictException('This is already closed. Reload the page.');
    return m;
  }

  /** The landlord is only asked to look at their own answer. */
  async ask(me: StaffMember, id: string) {
    const m = await this.open(id);
    const now = new Date();
    const { affected } = await this.repo
      .createQueryBuilder()
      .update({ askedAt: now })
      .where('"id" = :id AND ("askedAt" IS NULL OR "askedAt" < :lately)', { id, lately: new Date(now.getTime() - DAY_MS) })
      .execute();
    if (!affected) throw new BadRequestException('They were asked less than a day ago. Give them time to answer, or call them.');
    const home = theHome(m.property);
    await this.notifications.tell(m.property!.landlord.userId, {
      key: `living:check:${id}:${now.getTime()}`,
      text: `Look at what you said about ${topicWords(m.topic)} at ${home}. If it's different now, change your answer so tenants know what to expect.`,
      link: { label: 'Check your answer', href: `/landlord/listings/${m.propertyId}` },
      hosts: true,
    });
    await this.log(me, m, `Asked the landlord about ${topicWords(m.topic)} again`);
    return this.one(id);
  }

  /** Ops picks the time and who goes. */
  async visit(user: Users, me: StaffMember, id: string) {
    const m = await this.open(id);
    await this.visits.lookAgain(user, m.property!, `Look at ${topicWords(m.topic)} again. Ask a neighbour what it's like.`);
    await this.log(me, m, 'Asked for another visit');
    return this.one(id);
  }

  /** Both stay up for tenants to see. */
  async keep(me: StaffMember, id: string) {
    const m = await this.open(id);
    const { affected } = await this.repo.update({ id, decidedAt: IsNull() }, { decision: 'kept', decidedAt: new Date(), decidedBy: me.userId });
    if (!affected) throw new ConflictException('This is already closed. Reload the page.');
    await this.log(me, m, `Kept both answers about ${topicWords(m.topic)}`);
    return this.one(id);
  }

  async call(me: StaffMember, id: string, note: string) {
    const m = await this.repo.findOne({ where: { id }, relations: WITH_HOME });
    if (!m) throw new NotFoundException('Not found');
    await this.log(me, m, 'Called the landlord', note);
    return this.one(id);
  }

  private log(me: StaffMember, m: LivingMismatch, did: string, why?: string) {
    return this.staff.log(me, { did, itemType: 'living', itemId: m.id, item: theHome(m.property), zoneId: m.property!.zoneId, why: why ?? null });
  }
}
