import { ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource, In, IsNull, MoreThan, Not } from 'typeorm';
import { Users } from '@database/entities';
import { AgreementAcceptance } from '@entities/agreement/agreement-acceptance.entity';
import { AgreementAsk } from '@entities/agreement/agreement-ask.entity';
import { AgreementVersion } from '@entities/agreement/agreement-version.entity';
import { Agreement } from '@entities/agreement/agreement.entity';
import { Landlord, LandlordStatus } from '@entities/landlord/landlord.entity';
import { Property } from '@entities/property/property.entity';
import type { PublishWordingDto } from '@/common/dto/agreement.dto';
import { personName } from '@/common/utils/format';
import { siteUrl } from '@/common/utils/site';
import { AgentsService } from '@/modules/agents/agents.service';
import { homeView } from '@/modules/agents/home-people.service';
import { MailService } from '@/modules/mail/mail.service';
import { theHome } from '@/modules/notifications/notification-words';
import { standardSections } from './agreement-text';

const DAY_MS = 86_400_000;
const LETTING = In([LandlordStatus.ACTIVE, LandlordStatus.PENDING]);

/**
 * TuCasa's one standard agreement: its wording, and which landlords agreed to it.
 * A landlord agrees once, and again before their next yes when the wording changes.
 */
@Injectable()
export class WordingService {
  private readonly logger = new Logger(WordingService.name);

  constructor(
    private readonly ds: DataSource,
    private readonly agents: AgentsService,
    private readonly mail: MailService,
  ) {}

  private get versions() {
    return this.ds.getRepository(AgreementVersion);
  }

  async current(): Promise<AgreementVersion> {
    const [latest] = await this.versions.find({ order: { number: 'DESC' }, take: 1 });
    return latest;
  }

  async version(number: number): Promise<AgreementVersion> {
    const v = await this.versions.findOne({ where: { number } });
    if (!v) throw new NotFoundException('There is no such version');
    return v;
  }

  // ─── The landlord ────────────────────────────────────────

  /** The wording in use now, and whether this landlord has agreed to it. */
  async forLandlord(user: Users) {
    const [now, landlord] = await Promise.all([this.current(), this.landlordOf(user.id)]);
    const last = landlord && (await this.lastAgreed(landlord.id));
    const state = !last ? 'never' : last.version === now.number ? 'agreed' : 'changed';
    const since = state === 'changed' ? await this.versions.find({ where: { number: MoreThan(last!.version) }, order: { number: 'ASC' } }) : [];
    return {
      version: now.number,
      publishedAt: now.publishedAt,
      sections: standardSections(now.wording),
      state,
      agreedAt: state === 'agreed' ? last!.agreedAt : null,
      changes: since.map((v) => v.changes).filter(Boolean),
    };
  }

  async accept(user: Users, version: number) {
    const [now, landlord] = await Promise.all([this.current(), this.landlordOf(user.id)]);
    if (!landlord) throw new ForbiddenException('Only a landlord can agree to this');
    if (version !== now.number) throw new ConflictException('The agreement has just changed. Read the new wording first.');
    await this.ds.getRepository(AgreementAcceptance).createQueryBuilder().insert().values({ landlordId: landlord.id, version, agreedAt: new Date() }).orIgnore().execute();
    void this.tellWaitingAgents(landlord, version);
    return this.forLandlord(user);
  }

  /** Before a home goes live: the landlord has agreed to TuCasa's agreement at least once. */
  async mustHaveAgreedOnce(landlordId: string, byUserId: string) {
    if (!(await this.lastAgreed(landlordId))) await this.refuse(landlordId, byUserId);
  }

  /** Before a yes: the landlord has agreed to the wording in use now. */
  async mustHaveAgreed(landlordId: string, byUserId: string): Promise<AgreementAcceptance> {
    const [now, last] = await Promise.all([this.current(), this.lastAgreed(landlordId)]);
    if (last?.version !== now.number) await this.refuse(landlordId, byUserId);
    return last!;
  }

  private async refuse(landlordId: string, byUserId: string): Promise<never> {
    const landlord = await this.ds.getRepository(Landlord).findOneOrFail({ where: { id: landlordId }, relations: ['user'] });
    if (landlord.userId === byUserId) {
      throw new ConflictException({ statusCode: 409, code: 'AGREEMENT_NEEDED', message: "Agree to TuCasa's standard agreement first" });
    }
    throw new ConflictException({ statusCode: 409, code: 'LANDLORD_MUST_AGREE', message: `${personName(landlord.user) ?? 'The landlord'} has to agree to the standard agreement first` });
  }

  private lastAgreed(landlordId: string) {
    return this.ds.getRepository(AgreementAcceptance).findOne({ where: { landlordId }, order: { version: 'DESC' } });
  }

  private landlordOf(userId: string) {
    return this.ds.getRepository(Landlord).findOne({ where: { userId }, relations: ['user'] });
  }

  // ─── An agent waiting for a landlord ─────────────────────

  /** Opening the page asks the landlord, once per version. */
  async waiting(user: Users, propertyId: string) {
    const { home, landlord } = await this.lookedAfterBy(user, propertyId);
    const [now, last] = await Promise.all([this.current(), this.lastAgreed(landlord.id)]);
    const agreed = last?.version === now.number;
    const key = { landlordId: landlord.id, agentUserId: user.id, version: now.number };
    const asks = this.ds.getRepository(AgreementAsk);
    if (!agreed) {
      const made = await asks.createQueryBuilder().insert().values({ ...key, askedAt: new Date() }).orIgnore().returning('id').execute();
      if (made.raw.length) await this.askByEmail(landlord, home, user);
    }
    const ask = await asks.findOne({ where: key });
    return {
      home: homeView(home),
      landlordName: personName(landlord.user),
      agreed,
      /** They agreed before; it's the new wording they haven't read. */
      changed: !agreed && !!last,
      askedAt: ask?.askedAt ?? null,
      remindedAt: ask?.remindedAt ?? null,
      canRemind: !agreed && !!ask && Date.now() - (ask.remindedAt ?? ask.askedAt).getTime() > DAY_MS,
    };
  }

  /** One reminder a day. */
  async remind(user: Users, propertyId: string) {
    const { home, landlord } = await this.lookedAfterBy(user, propertyId);
    const { number } = await this.current();
    const claimed = await this.ds
      .getRepository(AgreementAsk)
      .createQueryBuilder()
      .update()
      .set({ remindedAt: () => 'now()' })
      .where('"landlordId" = :landlordId AND "agentUserId" = :agentUserId AND "version" = :number', { landlordId: landlord.id, agentUserId: user.id, number })
      .andWhere(`COALESCE("remindedAt", "askedAt") < now() - interval '1 day'`)
      .returning('id')
      .execute();
    if (!claimed.raw.length) throw new ConflictException('You can send one reminder a day');
    await this.askByEmail(landlord, home, user);
    return this.waiting(user, propertyId);
  }

  private async lookedAfterBy(user: Users, propertyId: string) {
    const agent = await this.agents.agentLookingAfter(propertyId);
    if (agent?.userId !== user.id) throw new NotFoundException('Property not found');
    const home = await this.ds.getRepository(Property).findOneOrFail({ where: { id: propertyId }, relations: ['landlord', 'landlord.user'] });
    return { home, landlord: home.landlord };
  }

  private askByEmail(landlord: Landlord, home: Property, agent: Users) {
    return this.email(landlord.user, `${personName(agent) ?? 'Your agent'} needs you to agree to the standard agreement`, [
      `They can't say yes to a tenant for ${theHome(home)} until you do, and they can't agree for you.`,
      'It takes a minute, and covers every home you list on TuCasa.',
    ]);
  }

  private async tellWaitingAgents(landlord: Landlord, version: number) {
    try {
      const asks = await this.ds.getRepository(AgreementAsk).find({ where: { landlordId: landlord.id, version } });
      if (!asks.length) return;
      const agents = await this.ds.getRepository(Users).find({ where: { id: In(asks.map((a) => a.agentUserId)) } });
      const name = personName(landlord.user) ?? 'The landlord';
      for (const a of agents) await this.mail.sendAgentNotice(a.email, `${name} agreed to the standard agreement`, ['You can say yes to tenants for their homes now.']);
    } catch (err) {
      this.logger.error(`Agents of ${landlord.id} not told they agreed: ${(err as Error).message}`);
    }
  }

  // ─── Staff ───────────────────────────────────────────────

  async forStaff() {
    const all = await this.versions.find({ order: { number: 'DESC' } });
    const [now, ...past] = all;
    const people = await this.ds.getRepository(Users).find({ where: { id: In(all.map((v) => v.publishedById).filter(Boolean)) } });
    const nameOf = (id: string | null) => personName(people.find((p) => p.id === id)) ?? null;
    const [landlords, agreed, used] = await Promise.all([
      this.ds.getRepository(Landlord).countBy({ status: LETTING }),
      this.ds
        .getRepository(AgreementAcceptance)
        .createQueryBuilder('a')
        .innerJoin(Landlord, 'l', 'l.id = a."landlordId" AND l.status IN (:...letting)', { letting: LETTING.value })
        .where('a.version = :v', { v: now.number })
        .getCount(),
      Promise.all(all.map((v) => this.ds.getRepository(Agreement).countBy({ version: v.number, inForceAt: Not(IsNull()) }))),
    ]);
    return {
      current: {
        version: now.number,
        wording: now.wording,
        publishedAt: now.publishedAt,
        publishedBy: nameOf(now.publishedById),
        lawyerCheckedAt: now.lawyerCheckedAt,
        landlords,
        landlordsAgreed: agreed,
        bookings: used[0],
      },
      past: past.map((v, i) => ({ version: v.number, from: v.publishedAt, to: all[i].publishedAt, bookings: used[i + 1] })),
    };
  }

  async read(number: number) {
    const [v, now] = await Promise.all([this.version(number), this.current()]);
    return { version: v.number, publishedAt: v.publishedAt, inUse: v.number === now.number, sections: standardSections(v.wording) };
  }

  async publish(user: Users, dto: PublishWordingDto) {
    const now = await this.current();
    if (dto.after !== now.number) throw new ConflictException('Someone else has just published new wording. Read it before writing yours.');
    const at = new Date();
    const made = await this.versions
      .createQueryBuilder()
      .insert()
      .values({ number: now.number + 1, wording: { ...dto.wording }, changes: dto.changes, publishedAt: at, publishedById: user.id, lawyerCheckedAt: at })
      .orIgnore()
      .returning('number')
      .execute();
    if (!made.raw.length) throw new ConflictException('Someone else has just published new wording. Read it before writing yours.');
    // Hundreds of emails: nobody waits for them, and the landlord's own pages ask too.
    void this.askEveryLandlord(dto.changes);
    return this.forStaff();
  }

  private async askEveryLandlord(changes: string) {
    const landlords = await this.ds.getRepository(Landlord).find({ where: { status: LETTING }, relations: ['user'] });
    for (const l of landlords) {
      await this.email(l.user, 'The standard agreement has changed', [changes, 'Agree before you say yes to your next tenant. Tenancies you already have keep the old wording.']);
    }
  }

  private async email(to: Users | undefined, subject: string, lines: string[]) {
    if (!to?.email) return;
    try {
      await this.mail.sendAgentNotice(to.email, subject, lines, { url: `${siteUrl()}/landlord/agreement`, label: 'Read and agree' });
    } catch (err) {
      this.logger.error(`Agreement email not sent: ${(err as Error).message}`);
    }
  }
}
