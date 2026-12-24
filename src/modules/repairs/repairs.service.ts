import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Not, Repository } from 'typeorm';
import { Role, Users } from '@database/entities';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { Property } from '@entities/property/property.entity';
import { Repair, RepairEvent, RepairStatus, type OpsReason, type RepairPhoto } from '@entities/repair/repair.entity';
import type { RepairCallDto, RepairReplyDto, ReportRepairDto } from '@/common/dto/repair.dto';
import type { UploadedDocument } from '@/common/utils/file-type';
import { personName } from '@/common/utils/format';
import { AgentsService } from '@/modules/agents/agents.service';
import { HomePeopleService, homeView, type HomePeople, type Person } from '@/modules/agents/home-people.service';
import { dayOf, todayInLagos } from '@/modules/booking/tenancy';
import { PrivatePhotosService } from '@/modules/minio/private-photos.service';
import { RepairNoticesService } from './repair-notices.service';
import { CONFIRM_MS, REOPEN_MS, endOfLagosDay, nextReminder, repairStage, repairTitle, replyBy, whatIsDue } from './repair-rules';

export const MAX_REPAIR_PHOTOS = 5;
const YEAR_MS = 366 * 86_400_000;

/** tenant: reported it. host: answers for the home. landlord: owns a home an agent answers for, so can only look. */
type Viewer = 'tenant' | 'host' | 'landlord' | 'staff';

/**
 * Repairs in homes tenants live in. The tenant reports, whoever looks after
 * the home replies with a date and marks it fixed, and the tenant confirms.
 * TuCasa keeps the record and calls when an urgent one goes unanswered.
 */
@Injectable()
export class RepairsService {
  private readonly logger = new Logger(RepairsService.name);

  constructor(
    @InjectRepository(Repair) private readonly repairs: Repository<Repair>,
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectRepository(Property) private readonly properties: Repository<Property>,
    private readonly ds: DataSource,
    private readonly agents: AgentsService,
    private readonly people: HomePeopleService,
    private readonly photos: PrivatePhotosService,
    private readonly notices: RepairNoticesService,
  ) {}

  // ─── The tenant ──────────────────────────────────────────

  /** The homes they live in now, and every repair they've reported. */
  async mine(user: Users) {
    const [homes, repairs] = await Promise.all([
      this.homesLivedIn(user.id),
      this.repairs.find({ where: { tenantId: user.id }, relations: ['property'], order: { createdAt: 'DESC' } }),
    ]);
    return {
      homes: await Promise.all(
        homes.map(async (b) => {
          const { answers } = await this.people.at(b.propertyId, user);
          return { bookingId: b.id, home: homeView(b.property), answeredBy: answers.name };
        }),
      ),
      repairs: await this.listView(repairs, () => 'tenant'),
    };
  }

  async report(user: Users, dto: ReportRepairDto, photos: UploadedDocument[] = []) {
    const home = (await this.homesLivedIn(user.id)).find((b) => b.id === dto.bookingId);
    if (!home) throw new ForbiddenException('You can report repairs in a home once you live there');
    const saved = await this.keepPhotos(home.propertyId, photos);
    return this.orRemove(saved, async () => {
      const id = await this.ds.transaction(async (tx) => {
        const now = new Date();
        const r = await tx.save(
          tx.create(Repair, {
            bookingId: home.id,
            propertyId: home.propertyId,
            tenantId: user.id,
            kind: dto.kind,
            details: dto.details,
            urgent: dto.urgency === 'urgent',
            waitingSince: now,
            createdAt: now,
          }),
        );
        await tx.save(tx.create(RepairEvent, { repairId: r.id, kind: 'reported', actorId: user.id, note: dto.details, photos: saved, at: now }));
        return r.id;
      });
      await this.announce(id, 1);
      return this.open(user, id);
    });
  }

  /** It got worse: the wait for a reply starts again, with 24 hours on it. */
  async makeUrgent(user: Users, id: string, note: string) {
    await this.asTenant(user, id, (r, log) => {
      if (r.urgent) throw new ConflictException('This is already urgent');
      this.mustBeOpen(r);
      r.urgent = true;
      this.startWaiting(r);
      log({ kind: 'made_urgent', note });
    });
    return this.open(user, id);
  }

  /** It's fixed, whether or not anyone marked it. */
  async confirm(user: Users, id: string) {
    await this.asTenant(user, id, (r, log) => {
      if (r.status === RepairStatus.CLOSED) throw new ConflictException('This repair is already closed');
      this.close(r, 'confirmed');
      log({ kind: 'confirmed' });
    });
    return this.open(user, id);
  }

  /** Still not fixed, or broken again. */
  async reopen(user: Users, id: string, note: string, photos: UploadedDocument[] = []) {
    const { propertyId } = await this.ownOrFail(user, id);
    const saved = await this.keepPhotos(propertyId, photos);
    return this.orRemove(saved, async () => {
      await this.asTenant(user, id, (r, log) => {
        if (r.status !== RepairStatus.FIXED && !this.canReopen(r)) throw new ConflictException("This repair can't be reopened. Report it again.");
        r.status = RepairStatus.OPEN;
        r.fixedAt = r.closedAt = r.closedBecause = null;
        this.startWaiting(r);
        log({ kind: 'reopened', note, photos: saved });
      });
      return this.open(user, id);
    });
  }

  // ─── Landlords and agents ────────────────────────────────

  /** Repairs in the homes they own or look after. */
  async toAnswer(user: Users) {
    const owned = await this.properties.find({ where: { landlord: { userId: user.id } }, select: { id: true } });
    const lookedAfter = user.role === Role.AGENT ? await this.agents.myProperties(user.id) : [];
    const ids = [...new Set([...owned, ...lookedAfter].map((p) => p.id))];
    if (!ids.length) return [];
    const rows = await this.repairs.find({ where: { propertyId: In(ids) }, relations: ['property', 'tenant'], order: { createdAt: 'DESC' }, take: 300 });
    const ownedIds = new Set(owned.map((p) => p.id));
    const list = await this.listView(rows, (r, people) => (people.answers.id === user.id ? 'host' : ownedIds.has(r.propertyId) ? 'landlord' : null));
    return list;
  }

  async reply(user: Users, id: string, dto: RepairReplyDto) {
    const now = new Date();
    const date = this.replyDate(dto, now);
    if (dto.kind === 'refuse' && !dto.message) throw new BadRequestException("Say why it isn't yours to fix");
    await this.asHost(user, id, (r, log) => {
      this.mustBeOpen(r);
      this.setReply(r, dto.kind, date, dto.message || null, now);
      log({ kind: 'replied', replyKind: dto.kind, date, note: dto.message || null });
      if (dto.kind !== 'refuse') return;
      if (r.urgent) {
        this.sendToOps(r, 'refused', now);
        log({ kind: 'sent_to_ops', opsReason: 'refused' });
      } else {
        this.close(r, 'refused');
        log({ kind: 'closed' });
      }
    });
    return this.open(user, id);
  }

  async markFixed(user: Users, id: string, note: string, photos: UploadedDocument[] = []) {
    const { propertyId } = await this.answerableOrFail(user, id);
    const saved = await this.keepPhotos(propertyId, photos);
    return this.orRemove(saved, async () => {
      await this.asHost(user, id, (r, log) => {
        this.mustBeOpen(r);
        r.status = RepairStatus.FIXED;
        r.fixedAt = new Date();
        r.waitingSince = r.opsSince = r.opsReason = null;
        log({ kind: 'fixed', note, photos: saved });
      });
      return this.open(user, id);
    });
  }

  // ─── TuCasa staff ────────────────────────────────────────

  /** Urgent repairs someone has to call about, longest waiting first. */
  async forOps(zones: string[] | null = null) {
    const rows = await this.repairs.find({
      where: { status: RepairStatus.OPEN, opsSince: Not(IsNull()), ...(zones && { property: { zoneId: In(zones) } }) },
      relations: ['property', 'tenant'],
      order: { opsSince: 'ASC' },
      take: 200,
    });
    return this.listView(rows, () => 'staff');
  }

  /** Notes from a call. With a date, the tenant sees it and the repair leaves the list. */
  async recordCall(staff: Users, id: string, dto: RepairCallDto) {
    const now = new Date();
    const date = dto.fixBy ? this.fixDay(dto.fixBy, now) : null;
    const row = await this.repairs.findOne({ where: { id }, relations: ['property'] });
    if (!row) throw new NotFoundException('Repair not found');
    const p = await this.peopleOn(row);
    if (![p.tenant, p.landlord, p.agent].some((x) => x?.id === dto.calledId)) throw new BadRequestException('Pick someone on this repair');
    await this.change(id, staff.id, (r, log) => {
      if (r.status !== RepairStatus.OPEN) throw new ConflictException('This repair is no longer open');
      if (date) this.setReply(r, 'fix', date, null, now);
      log({ kind: 'called', calledId: dto.calledId, note: dto.note, date });
    });
    return this.open(staff, id);
  }

  // ─── One repair ──────────────────────────────────────────

  async open(user: Users, id: string) {
    const r = await this.repairs.findOne({ where: { id }, relations: ['property', 'tenant', 'events', 'events.actor', 'events.called'] });
    const people = r && (await this.peopleOn(r));
    const viewer = r && people && this.viewerOf(user, people);
    if (!viewer) throw new NotFoundException('Repair not found');

    const events = r.events!.sort((a, b) => a.at.getTime() - b.at.getTime());
    const staff = viewer === 'staff';
    // Phone numbers go to staff, and to the two sides of a home an agent answers for (agents have no Messages page yet).
    const contact = (x: Person | null, show: boolean) => x && { id: x.id, name: x.name, firstName: x.firstName, phone: show ? x.phone : null };
    return {
      ...this.summary(r, people, viewer),
      details: r.details,
      reply: r.replyKind && {
        kind: r.replyKind,
        date: r.replyDate,
        message: r.replyMessage,
        at: r.repliedAt,
      },
      nextReminderAt: nextReminder(r),
      confirmBy: r.fixedAt && r.status === RepairStatus.FIXED ? new Date(r.fixedAt.getTime() + CONFIRM_MS) : null,
      reopenUntil: this.canReopen(r) ? new Date(r.closedAt!.getTime() + REOPEN_MS) : null,
      tenant: contact(people.tenant, staff || (viewer === 'host' && !!people.agent)),
      landlord: contact(people.landlord, staff),
      agent: contact(people.agent, staff || viewer === 'tenant' || viewer === 'landlord'),
      events: await Promise.all(
        events.map(async (e) => ({
          id: e.id,
          kind: e.kind,
          at: e.at,
          byMe: e.actorId === user.id,
          by: e.kind === 'called' && !staff ? null : personName(e.actor),
          replyKind: e.replyKind,
          date: e.date,
          opsReason: e.opsReason,
          // What was said on a call is for staff only.
          note: e.kind === 'called' && !staff ? null : e.note,
          called: staff ? personName(e.called) : null,
          photos: await this.photos.links(e.photos),
        })),
      ),
    };
  }

  // ─── The timer ───────────────────────────────────────────

  /** Reminds, sends urgent ones to Ops, and closes fixed ones nobody answered about. */
  @Cron('*/10 * * * *', { name: 'repairs-sweep' })
  async sweep(now = new Date()): Promise<void> {
    const rows = await this.repairs.find({ where: { status: Not(RepairStatus.CLOSED) }, relations: ['booking'] });
    for (const row of rows) {
      const gone = row.booking?.status !== BookingStatus.COMPLETED;
      if (!gone && !whatIsDue(row, now)) continue;
      try {
        await this.change(row.id, null, (r, log) => {
          if (gone) {
            this.close(r, 'moved_out', now);
            return log({ kind: 'closed' });
          }
          // Checked again now nobody else can change it.
          const due = whatIsDue(r, now);
          if (due === 'close') {
            this.close(r, 'no_answer', now);
            log({ kind: 'closed' });
          } else if (due === 'remind') {
            r.reminders += 1;
            log({ kind: 'reminded' });
          } else if (due) {
            this.sendToOps(r, due, now);
            log({ kind: 'sent_to_ops', opsReason: due });
          }
        });
      } catch (err) {
        this.logger.error(`Repair ${row.id} not swept: ${(err as Error).message}`);
      }
    }
  }

  // ─── Changing a repair ───────────────────────────────────

  /**
   * Changes a repair with nobody else changing it at the same time, writes
   * down what happened, then tells people.
   */
  private async change(id: string, actorId: string | null, edit: (r: Repair, log: (e: Partial<RepairEvent>) => void) => void) {
    const logged = await this.ds.transaction(async (tx) => {
      const r = await tx.findOne(Repair, { where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!r) throw new NotFoundException('Repair not found');
      const events: Partial<RepairEvent>[] = [];
      edit(r, (e) => events.push(e));
      await tx.save(r);
      const at = Date.now();
      // One after the other, so they always read in this order.
      await tx.save(events.map((e, i) => tx.create(RepairEvent, { actorId, ...e, repairId: id, at: new Date(at + i) })));
      return events.length;
    });
    if (logged) await this.announce(id, logged);
  }

  private async asTenant(user: Users, id: string, edit: Parameters<RepairsService['change']>[2]) {
    await this.ownOrFail(user, id);
    await this.change(id, user.id, edit);
  }

  private async asHost(user: Users, id: string, edit: Parameters<RepairsService['change']>[2]) {
    await this.answerableOrFail(user, id);
    await this.change(id, user.id, edit);
  }

  private async ownOrFail(user: Users, id: string) {
    const r = await this.repairs.findOne({ where: { id, tenantId: user.id } });
    if (!r) throw new NotFoundException('Repair not found');
    return r;
  }

  /** Only whoever answers for the home can reply. */
  private async answerableOrFail(user: Users, id: string) {
    const r = await this.repairs.findOne({ where: { id }, relations: ['property', 'tenant'] });
    const people = r && (await this.peopleOn(r));
    const viewer = r && people && this.viewerOf(user, people);
    if (!viewer || viewer === 'tenant') throw new NotFoundException('Repair not found');
    if (viewer !== 'host') throw new ForbiddenException(`${people.answers.name ?? 'Your agent'} answers repairs for this home`);
    return r;
  }

  private mustBeOpen(r: Repair) {
    if (r.status === RepairStatus.FIXED) throw new ConflictException('This repair is already marked as fixed');
    if (r.status === RepairStatus.CLOSED) throw new ConflictException('This repair is closed');
  }

  private startWaiting(r: Repair) {
    Object.assign(r, { waitingSince: new Date(), reminders: 0, replyKind: null, replyDate: null, replyMessage: null, repliedAt: null, opsSince: null, opsReason: null });
  }

  private setReply(r: Repair, replyKind: RepairReplyDto['kind'], replyDate: Date | null, replyMessage: string | null, repliedAt: Date) {
    Object.assign(r, { waitingSince: null, replyKind, replyDate, replyMessage, repliedAt, opsSince: null, opsReason: null });
  }

  private sendToOps(r: Repair, opsReason: OpsReason, opsSince: Date) {
    Object.assign(r, { opsReason, opsSince });
  }

  private close(r: Repair, closedBecause: Repair['closedBecause'], closedAt = new Date()) {
    Object.assign(r, { status: RepairStatus.CLOSED, closedBecause, closedAt, waitingSince: null, opsSince: null, opsReason: null });
  }

  private canReopen(r: Repair) {
    return (
      r.status === RepairStatus.CLOSED &&
      (r.closedBecause === 'confirmed' || r.closedBecause === 'no_answer') &&
      Date.now() < r.closedAt!.getTime() + REOPEN_MS
    );
  }

  private replyDate(dto: RepairReplyDto, now: Date): Date | null {
    if (dto.kind === 'refuse') return null;
    if (dto.kind === 'fix') {
      if (!dto.fixBy) throw new BadRequestException('Pick the day it will be fixed by');
      return this.fixDay(dto.fixBy, now);
    }
    const at = dto.comingAt ? new Date(dto.comingAt) : null;
    if (!at) throw new BadRequestException("Pick when you're coming");
    if (at <= now || at.getTime() > now.getTime() + YEAR_MS) throw new BadRequestException('Pick a time that is still to come');
    return at;
  }

  private fixDay(day: string, now: Date): Date {
    const end = endOfLagosDay(day);
    if (!(end > now) || end.getTime() > now.getTime() + YEAR_MS) throw new BadRequestException('Pick today or a day after it');
    return end;
  }

  // ─── Photos ──────────────────────────────────────────────

  private keepPhotos(propertyId: string, files: UploadedDocument[]): Promise<RepairPhoto[]> {
    return this.photos.keep(`repairs/${propertyId}`, files);
  }

  /** Doesn't leave photos behind for a change that didn't happen. */
  private async orRemove<T>(photos: RepairPhoto[], work: () => Promise<T>): Promise<T> {
    try {
      return await work();
    } catch (err) {
      await this.dropUnused(photos);
      throw err;
    }
  }

  private async dropUnused(photos: RepairPhoto[]) {
    if (!photos.length) return;
    const used = await this.ds
      .getRepository(RepairEvent)
      .createQueryBuilder('e')
      .where('e.photos @> :one', { one: JSON.stringify([{ key: photos[0].key }]) })
      .getExists();
    if (!used) await this.photos.remove(photos);
  }

  // ─── People and homes ────────────────────────────────────

  /** Paid for and moved into, and the year isn't over. */
  private async homesLivedIn(userId: string) {
    const rows = await this.bookings.find({ where: { userId, status: BookingStatus.COMPLETED }, relations: ['property'], order: { moveInDate: 'DESC' } });
    const today = todayInLagos();
    const here = rows.filter((b) => dayOf(b.moveInDate) <= today);
    // On the day a new year starts, last year's booking may not have ended yet.
    return here.filter((b, i) => here.findIndex((x) => x.propertyId === b.propertyId) === i);
  }

  private async peopleOn(r: Repair): Promise<HomePeople> {
    const tenant = r.tenant ?? (await this.ds.getRepository(Users).findOneOrFail({ where: { id: r.tenantId } }));
    return this.people.at(r.propertyId, tenant);
  }

  private viewerOf(user: Users, p: HomePeople): Viewer | null {
    if (p.tenant.id === user.id) return 'tenant';
    if (p.answers.id === user.id) return 'host';
    if (p.landlord.id === user.id) return 'landlord';
    return user.role === Role.ADMIN ? 'staff' : null;
  }

  /** Tells people about the last things that happened. The change is already saved, so this never fails it. */
  private async announce(id: string, count: number) {
    try {
      const r = await this.repairs.findOneOrFail({ where: { id }, relations: ['property', 'tenant', 'events'] });
      const people = await this.peopleOn(r);
      const latest = r.events!.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(-count);
      // Emails can be slow, and nobody has to wait for them.
      void (async () => {
        for (const e of latest) await this.notices.send(r, e, people);
      })().catch((err: Error) => this.logger.error(`Repair ${id}: people not told: ${err.message}`));
    } catch (err) {
      this.logger.error(`Repair ${id}: people not told: ${(err as Error).message}`);
    }
  }

  // ─── Views ───────────────────────────────────────────────

  private summary(r: Repair, people: HomePeople, viewer: Viewer) {
    return {
      id: r.id,
      bookingId: r.bookingId,
      viewer,
      title: repairTitle(r.details),
      kind: r.kind,
      urgent: r.urgent,
      stage: repairStage(r),
      closedBecause: r.closedBecause,
      opsReason: r.opsReason,
      opsSince: r.opsSince,
      replyBy: replyBy(r),
      replyDate: r.replyDate,
      reportedAt: r.createdAt,
      home: homeView(r.property),
      tenantName: viewer === 'staff' ? people.tenant.name : people.tenant.firstName,
      answeredBy: { name: people.answers.name, firstName: people.answers.firstName, isAgent: !!people.agent },
    };
  }

  /** `viewerOf` returns null for repairs this person shouldn't see. */
  private async listView(rows: Repair[], viewerOf: (r: Repair, p: HomePeople) => Viewer | null) {
    const people = new Map<string, Promise<HomePeople>>();
    const out: ReturnType<RepairsService['summary']>[] = [];
    for (const r of rows) {
      const key = `${r.propertyId}:${r.tenantId}`;
      if (!people.has(key)) people.set(key, this.peopleOn(r));
      const p = await people.get(key)!;
      const viewer = viewerOf(r, p);
      if (viewer) out.push(this.summary(r, p, viewer));
    }
    return out;
  }
}
