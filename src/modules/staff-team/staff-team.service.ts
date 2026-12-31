import { createHash, randomBytes } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, type OnModuleInit } from '@nestjs/common';
import { AuthService } from '@thallesp/nestjs-better-auth';
import { DataSource, In, MoreThan } from 'typeorm';
import { Role, Users } from '@database/entities';
import { Zone } from '@entities/area/zone.entity';
import { StaffInvite } from '@entities/staff/staff-invite.entity';
import { StaffLog } from '@entities/staff/staff-log.entity';
import { StaffMember } from '@entities/staff/staff-member.entity';
import { SiteVisit } from '@entities/site-visit/site-visit.entity';
import { adminSiteUrl } from '@/common/utils/site';
import { personName } from '@/common/utils/format';
import { ApprovalsService } from '@/modules/approvals/approvals.service';
import { MailService } from '@/modules/mail/mail.service';
import { highRole, powersOf, roleName, zonesSeen } from '@/modules/staff/staff-powers';
import { StaffService } from '@/modules/staff/staff.service';
import type { EditStaffDto, InviteStaffDto, JoinStaffDto, SaveZonesDto } from './staff-team.dto';

const INVITE_DAYS = 7;
const DAY = 86_400_000;
const fingerprint = (token: string) => createHash('sha256').update(token).digest('hex');

type Seat = Pick<StaffMember, 'role' | 'zoneIds' | 'cityLead' | 'headOfOps'>;

/** Who works at TuCasa: inviting them, their role and zones, and turning off their access. */
@Injectable()
export class StaffTeamService implements OnModuleInit {
  private readonly logger = new Logger(StaffTeamService.name);

  constructor(
    private readonly ds: DataSource,
    private readonly staff: StaffService,
    private readonly approvals: ApprovalsService,
    private readonly mail: MailService,
    private readonly auth: AuthService,
  ) {}

  onModuleInit() {
    this.approvals.handle('access', {
      approve: async (a) => {
        if (a.data.inviteId) return this.send(a.data.inviteId);
        const { userId, seat, off, on } = a.data;
        if (on) return this.switchOn(userId);
        // Others may have gone since this was asked for.
        const now = await this.staff.person(userId);
        if (now?.active && now.role === 'super_admin' && seat?.role !== 'super_admin') await this.keepOneSuper(userId);
        if (off) await this.switchOff(userId);
        else await this.change(userId, seat);
      },
      drop: async (a) => {
        if (a.data.inviteId) await this.ds.getRepository(StaffInvite).update(a.data.inviteId, { status: 'cancelled' });
      },
    });
  }

  async list(me: StaffMember) {
    const [everyone, zones, invites] = await Promise.all([
      this.staff.everyone(),
      this.staff.allZones(),
      this.ds.getRepository(StaffInvite).find({ where: { status: In(['waiting', 'sent']) }, order: { createdAt: 'DESC' } }),
    ]);
    const people = everyone.filter((m) => m.active);
    return {
      people: people.map((m) => this.row(me, m, zones)),
      turnedOff: await Promise.all(
        everyone.filter((m) => !m.active).map(async (m) => ({ ...this.row(me, m, zones), needsApproval: await this.needsSecond(m), waiting: !!(await this.approvals.waitingFor('access', m.userId)) })),
      ),
      invites: invites
        .filter((i) => me.role === 'super_admin' || i.role === 'ops')
        .map((i) => ({
          id: i.id, name: i.name, email: i.email, role: i.role, roleName: roleName(i), covers: this.covers(i, zones),
          state: i.status === 'waiting' ? 'approval' : (i.expiresAt ?? new Date(0)) < new Date() ? 'ran_out' : 'sent', expiresAt: i.expiresAt,
        })),
      zones: zones.map((z) => {
        const ops = people.filter((m) => m.role === 'ops' && !m.headOfOps && m.zoneIds.includes(z.id));
        const cover = ops.length ? null : (people.find((m) => m.headOfOps) ?? people.find((m) => m.role === 'super_admin'));
        return { id: z.id, name: z.name, city: z.city, state: z.state, places: z.places, restOfState: z.restOfState, ops: ops.length, leads: ops.filter((m) => m.cityLead).map((m) => personName(m.user) ?? 'Staff'), coveredBy: cover ? personName(cover.user) : null };
      }),
      can: { invite: powersOf(me).includes('ops_staff'), anyone: me.role === 'super_admin', zones: powersOf(me).includes('settings') },
    };
  }

  async member(me: StaffMember, userId: string) {
    const m = await this.staff.person(userId);
    if (!m) throw new NotFoundException('Staff member not found');
    if (!this.seesTeam(me, m)) throw new ForbiddenException('You only see your own team');
    const week = new Date(Date.now() - 7 * DAY);
    const [zones, leads, visits, did, log] = await Promise.all([
      this.staff.allZones(),
      m.role === 'ops' && !m.headOfOps ? this.staff.leadsOf(m.zoneIds[0] ?? null) : [],
      this.ds.getRepository(SiteVisit).count({ where: { staffId: userId, status: 'done' as SiteVisit['status'], endedAt: MoreThan(week) } }),
      this.ds.getRepository(StaffLog).createQueryBuilder('l').select('l.itemType', 'type').addSelect('COUNT(DISTINCT l.itemId)', 'n').where('l.staffId = :userId AND l.createdAt > :week', { userId, week }).groupBy('l.itemType').getRawMany<{ type: string; n: string }>(),
      this.ds.getRepository(StaffLog).find({ where: { staffId: userId }, order: { createdAt: 'DESC' }, take: 20 }),
    ]);
    const n = (...types: string[]) => did.filter((d) => types.includes(d.type)).reduce((t, d) => t + Number(d.n), 0);
    return {
      ...this.row(me, m, zones),
      joinedAt: m.createdAt,
      active: m.active,
      twoStep: !!m.user?.twoFactorEnabled,
      lead: leads.filter((l) => l.userId !== userId).map((l) => personName(l.user))[0] ?? null,
      week: { visits, flags: n('flag', 'charge_report'), requests: n('agent_request'), checks: n('user', 'landlord'), money: n('payment', 'allocation', 'payout', 'refund', 'refund_case'), help: n('help', 'report') },
      activity: await this.staff.withWho(log),
    };
  }

  // ─── Inviting ────────────────────────────────────────────

  /** Emails them a link, or asks a second Super admin first. */
  async invite(me: StaffMember, dto: InviteStaffDto) {
    const seat = await this.seat(me, dto);
    const email = dto.email.trim().toLowerCase();
    if (await this.ds.getRepository(Users).exists({ where: { email } }))
      throw new ConflictException({ code: 'EMAIL_USED', message: 'Someone already uses this email on TuCasa. Use a work email that has no account yet.' });
    const repo = this.ds.getRepository(StaffInvite);
    const open = await repo.findOne({ where: { email, status: In(['waiting', 'sent']) } });
    if (open?.status === 'waiting') throw new ConflictException({ code: 'ALREADY_WAITING', message: 'An invite for this email is already waiting for approval.' });
    if (open) await repo.update(open.id, { status: 'cancelled' });
    const invite = await repo.save(repo.create({ ...seat, name: dto.name.trim(), email, invitedById: me.userId }));
    if (await this.needsSecond(seat)) {
      const why = dto.why?.trim();
      if (!why) {
        await repo.delete(invite.id);
        throw new BadRequestException('Say why they need this access');
      }
      try {
        await this.askForAccess(me, { name: invite.name, seat, itemId: invite.id, data: { inviteId: invite.id }, why, isNew: true });
      } catch (err) {
        await repo.delete(invite.id);
        throw err;
      }
      return { state: 'approval' as const };
    }
    await this.send(invite.id);
    await this.staff.log(me, { did: `Invited ${invite.name} as ${roleName(seat)}`, itemType: 'staff', itemId: invite.id, item: invite.name });
    return { state: 'sent' as const };
  }

  async sendAgain(me: StaffMember, id: string) {
    const invite = await this.openInvite(me, id);
    if (invite.status !== 'sent') throw new ConflictException('This invite is waiting for approval');
    await this.send(id);
    await this.staff.log(me, { did: `Sent ${invite.name}'s invite again`, itemType: 'staff', itemId: id, item: invite.name });
    return this.list(me);
  }

  async cancelInvite(me: StaffMember, id: string) {
    const invite = await this.openInvite(me, id);
    if (invite.status !== 'sent') throw new ConflictException('Take back the approval request instead');
    await this.ds.getRepository(StaffInvite).update(id, { status: 'cancelled', tokenHash: null });
    await this.staff.log(me, { did: `Cancelled ${invite.name}'s invite`, itemType: 'staff', itemId: id, item: invite.name });
    return this.list(me);
  }

  async openLink(token: string) {
    const i = await this.byToken(token);
    return { name: i.name, email: i.email, roleName: roleName(i), covers: this.covers(i, await this.staff.allZones()), needsTwoStep: !!highRole(i) };
  }

  /** They choose a password; the link proved the email is theirs. */
  async join(dto: JoinStaffDto) {
    const invite = await this.byToken(dto.token);
    // Claimed first, so the same link can't be used twice at once.
    const { affected } = await this.ds.getRepository(StaffInvite).update({ id: invite.id, status: 'sent' }, { status: 'joined', tokenHash: null });
    if (!affected) throw new NotFoundException({ code: 'INVITE_GONE', message: 'This invite has been used.' });
    const [firstName, ...rest] = invite.name.split(/\s+/);
    try {
      const made = await this.auth.api.signUpEmail({ body: { email: invite.email, password: dto.password, name: invite.name, firstName, lastName: rest.join(' ') } as never });
      await this.ds.transaction(async (em) => {
        await em.update(Users, made.user.id, { role: Role.ADMIN, emailVerified: true });
        await em.insert(StaffMember, { userId: made.user.id, role: invite.role, zoneIds: invite.zoneIds, cityLead: invite.cityLead, headOfOps: invite.headOfOps, needsTwoStep: !!highRole(invite) });
      });
      await this.staff.log(await this.staff.person(made.user.id), { did: `Joined TuCasa as ${roleName(invite)}`, itemType: 'staff', itemId: made.user.id, item: invite.name });
      return { email: invite.email };
    } catch (err) {
      await this.ds.getRepository(StaffInvite).update(invite.id, { status: 'sent', tokenHash: fingerprint(dto.token) });
      this.logger.error(`Invite ${invite.id} not accepted: ${(err as Error).message}`);
      throw new BadRequestException("We couldn't make your account. Try again, or ask for a new invite.");
    }
  }

  // ─── Changing someone ────────────────────────────────────

  async edit(me: StaffMember, userId: string, dto: EditStaffDto) {
    const m = await this.mine(me, userId);
    const seat = await this.seat(me, dto);
    if (m.role === 'super_admin' && seat.role !== 'super_admin') {
      await this.askToRemove(me, m, seat, dto.why);
      return { state: 'approval' as const };
    }
    if (highRole(seat) !== highRole(m) && (await this.needsSecond(seat))) {
      const why = dto.why?.trim();
      if (!why) throw new BadRequestException('Say why they need this access');
      await this.askForAccess(me, { name: personName(m.user) ?? 'Staff', seat, itemId: userId, data: { userId, seat }, why, isNew: false });
      return { state: 'approval' as const };
    }
    const was = `${roleName(m)}, ${this.covers(m, await this.staff.allZones())}`;
    await this.change(userId, seat);
    await this.staff.log(me, { did: `Changed ${personName(m.user)} from ${was} to ${roleName(seat)}, ${this.covers(seat, await this.staff.allZones())}`, itemType: 'staff', itemId: userId, item: personName(m.user) });
    return { state: 'saved' as const };
  }

  /** Signs them out everywhere. What they did stays in the log. A Super admin goes only when a second one agrees. */
  async turnOff(me: StaffMember, userId: string, why?: string) {
    const m = await this.mine(me, userId);
    if (m.role === 'super_admin') {
      await this.askToRemove(me, m, null, why);
      return { state: 'approval' as const };
    }
    await this.switchOff(userId);
    await this.staff.log(me, { did: `Turned off ${personName(m.user)}'s access`, itemType: 'staff', itemId: userId, item: personName(m.user) });
    return { state: 'off' as const };
  }

  private async switchOff(userId: string) {
    await this.ds.transaction(async (em) => {
      await em.update(StaffMember, userId, { active: false });
      await em.update(Users, userId, { banned: true, banReason: 'Staff access turned off' });
      await em.query(`DELETE FROM "session" WHERE "userId" = $1`, [userId]);
    });
  }

  /** A role that needs a second person to give needs one to give back too. */
  async turnOn(me: StaffMember, userId: string, why?: string) {
    const m = await this.staff.person(userId);
    if (!m || m.active) throw new NotFoundException('Nobody to turn on again');
    if (me.role !== 'super_admin') throw new ForbiddenException('Only a Super admin can turn access back on');
    if (await this.needsSecond(m)) {
      await this.askToReturn(me, m, why);
      return { state: 'approval' as const };
    }
    await this.switchOn(userId);
    await this.staff.log(me, { did: `Turned ${personName(m.user)}'s access back on`, itemType: 'staff', itemId: userId, item: personName(m.user) });
    return { state: 'on' as const };
  }

  private async switchOn(userId: string) {
    const m = await this.staff.person(userId);
    if (!m || m.active) throw new ConflictException('Their access is already on');
    await this.ds.transaction(async (em) => {
      await em.update(StaffMember, userId, { active: true, ...(highRole(m) ? { needsTwoStep: true } : {}) });
      await em.update(Users, userId, { banned: false, banReason: null as never });
    });
  }

  // ─── Zones ───────────────────────────────────────────────

  async saveZones(me: StaffMember, dto: SaveZonesDto) {
    const now = await this.staff.allZones();
    const names = dto.zones.map((z) => z.name.trim().toLowerCase());
    if (new Set(names).size !== names.length) throw new BadRequestException('Two zones have the same name');
    const cities = new Map(now.map((z) => [z.city, z.state]));
    const next: Zone[] = dto.zones.map((z, position) => {
      const state = cities.get(z.city);
      if (!state) throw new BadRequestException(`Open ${z.city} under Areas first`);
      if (z.id && !now.some((n) => n.id === z.id)) throw new BadRequestException('That zone has gone. Load the page again.');
      const id = z.id ?? z.name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
      return { id, name: z.name.trim(), city: z.city, state, places: [...new Set(z.places.map((p) => p.trim()).filter(Boolean))], restOfState: z.restOfState, position };
    });
    for (const state of new Set(next.map((z) => z.state))) {
      const rest = next.filter((z) => z.state === state && z.restOfState).length;
      const had = now.some((z) => z.state === state && z.restOfState);
      if (rest > 1 || (had && !rest)) throw new BadRequestException(`Pick one zone in ${state} that takes everywhere else in the state`);
    }
    const gone = now.filter((z) => !next.some((n) => n.id === z.id));
    const held = (await this.staff.everyone()).find((m) => m.active && m.zoneIds.some((z) => gone.some((g) => g.id === z)));
    if (held) throw new ConflictException({ code: 'ZONE_IN_USE', message: `${personName(held.user)} covers a zone you're removing. Move them to another zone first.` });
    for (const city of cities.keys()) if (!next.some((z) => z.city === city)) throw new BadRequestException(`${city} needs at least one zone`);
    await this.ds.transaction(async (em) => {
      if (gone.length) await em.delete(Zone, gone.map((z) => z.id));
      await em.save(Zone, next);
    });
    const moved = await this.staff.placeHomes(true);
    await this.staff.log(me, { did: `Changed the zones. ${moved} ${moved === 1 ? 'home' : 'homes'} moved to another zone`, itemType: 'setting' });
    return this.list(me);
  }

  // ─── Helpers ─────────────────────────────────────────────

  private row(me: StaffMember, m: StaffMember, zones: Zone[]) {
    return {
      userId: m.userId,
      name: personName(m.user) ?? 'Staff',
      email: m.user?.email ?? null,
      role: m.role,
      roleName: roleName(m),
      cityLead: m.cityLead,
      headOfOps: m.headOfOps,
      zoneIds: zonesSeen(m) ?? [],
      covers: this.covers(m, zones),
      lastActiveAt: m.lastActiveAt,
      isYou: m.userId === me.userId,
      canEdit: m.active && m.userId !== me.userId && this.mayManage(me, m),
    };
  }

  private covers(s: Seat, zones: Zone[]) {
    const seen = zonesSeen(s);
    return seen ? zones.filter((z) => seen.includes(z.id)).map((z) => z.name).join(' and ') || 'No zone' : 'All cities';
  }

  private seesTeam(me: StaffMember, m: StaffMember) {
    return me.userId === m.userId || me.role === 'super_admin' || me.role === 'read_only' || (m.role === 'ops' && (me.headOfOps || (me.cityLead && m.zoneIds.some((z) => me.zoneIds.includes(z)))));
  }

  /** The Head of ops looks after Ops staff, but not other Heads of ops. */
  private mayManage(me: StaffMember, m: Pick<StaffMember, 'role' | 'headOfOps'>) {
    return me.role === 'super_admin' || (me.role === 'ops' && me.headOfOps && m.role === 'ops' && !m.headOfOps);
  }

  private async mine(me: StaffMember, userId: string) {
    const m = await this.staff.person(userId);
    if (!m?.active) throw new NotFoundException('Staff member not found');
    if (m.userId === me.userId) throw new ForbiddenException("You can't change your own access. Ask another Super admin.");
    if (!this.mayManage(me, m)) throw new ForbiddenException('Only a Super admin can change this person');
    return m;
  }

  /** What they'll have, tidied: switches only on Ops, and money and read-only roles always cover every city. */
  private async seat(me: StaffMember, dto: EditStaffDto): Promise<Seat> {
    const ops = dto.role === 'ops';
    const headOfOps = ops && !!dto.headOfOps;
    const cityLead = ops && !headOfOps && !!dto.cityLead;
    if (!this.mayManage(me, { role: dto.role, headOfOps })) throw new ForbiddenException('Only a Super admin can give this role');
    const byZone = (ops && !headOfOps) || dto.role === 'support';
    const known = (await this.staff.allZones()).map((z) => z.id);
    const zoneIds = byZone ? [...new Set(dto.zoneIds)].filter((z) => known.includes(z)) : [];
    if (ops && !headOfOps && !zoneIds.length) throw new BadRequestException('Pick at least one zone');
    return { role: dto.role, zoneIds: zoneIds.length === known.length && !ops ? [] : zoneIds, cityLead, headOfOps };
  }

  /** With only one Super admin there's no second one to ask, so they may add the next by themselves. */
  private async needsSecond(seat: Seat) {
    const high = highRole(seat);
    if (high !== 'super_admin') return !!high;
    return (await this.staff.everyone()).filter((m) => m.active && m.role === 'super_admin').length > 1;
  }

  private async askForAccess(me: StaffMember, a: { name: string; seat: Seat; itemId: string; data: Record<string, unknown>; why: string; isNew: boolean }) {
    const role = roleName(a.seat);
    const now = (await this.staff.everyone()).filter((m) => m.active && highRole(m) === highRole(a.seat)).map((m) => personName(m.user));
    return this.approvals.raise(me, {
      kind: 'access',
      title: `Give ${role} access to ${a.name}`,
      reason: a.why,
      itemType: 'staff',
      itemId: a.itemId,
      item: a.name,
      data: a.data,
      detail: {
        groups: [
          { title: 'Access', rows: [['Role', role], ['Cities', 'All cities'], a.seat.headOfOps ? ['Can approve', 'Large refunds, own rates and removing homes'] : ['Can move money', 'Yes, within the approval rules']] },
          { title: 'Checks', rows: [['Two-step login', a.isNew ? 'Needed the first time they sign in' : 'Needed before they can do anything'], [`${role} staff now`, `${now.length}${now.length ? `, ${now.join(', ')}` : ''}`]] },
        ],
        approve: { title: `Give ${a.name} ${role} access?`, text: a.isNew ? `${a.name} gets an invite by email. It runs out in ${INVITE_DAYS} days.` : `${a.name}'s role changes straight away.`, action: 'Approve access' },
        back: { title: `Decline ${role} access for ${a.name}?`, text: a.isNew ? 'No invite is sent. Whoever asked sees your reason.' : 'Their role stays as it is. Whoever asked sees your reason.' },
        meanwhile: a.isNew ? `${a.name} gets an invite once another Super admin approves.` : `${a.name} keeps the role they have until then.`,
        done: a.isNew ? `${a.name} has an invite. It runs out in ${INVITE_DAYS} days.` : `${a.name} now has ${role} access.`,
        href: '/settings/staff',
      },
    });
  }

  /** Taking away Super admin: turned off, or moved to `seat`. One person can't clear the others out and then approve their own work. */
  private async askToRemove(me: StaffMember, m: StaffMember, seat: Seat | null, reason?: string) {
    await this.keepOneSuper(m.userId);
    const why = reason?.trim();
    if (!why) throw new BadRequestException('Say why they should stop being a Super admin');
    const name = personName(m.user) ?? 'Staff';
    const role = seat && roleName(seat);
    const left = (await this.staff.everyone()).filter((o) => o.active && o.role === 'super_admin' && o.userId !== m.userId).map((o) => personName(o.user));
    await this.approvals.raise(me, {
      kind: 'access',
      title: role ? `Change ${name} from Super admin to ${role}` : `Turn off ${name}'s Super admin access`,
      reason: why,
      itemType: 'staff',
      itemId: m.userId,
      item: name,
      data: seat ? { userId: m.userId, seat } : { userId: m.userId, off: true },
      detail: {
        groups: [{ title: 'Access', rows: [['Role now', 'Super admin'], ['Role after', role ?? 'None, their access is off'], ['Super admins left', `${left.length}, ${left.join(', ')}`]] }],
        approve: role
          ? { title: `Change ${name} to ${role}?`, text: `${name}'s role changes straight away.`, action: 'Approve the change' }
          : { title: `Turn off ${name}'s access?`, text: `${name} is signed out everywhere and can't sign in.`, action: 'Turn off access' },
        back: { title: `Keep ${name} as a Super admin?`, text: 'Nothing changes. Whoever asked sees your reason.' },
        meanwhile: `${name} stays a Super admin until another Super admin approves.`,
        done: role ? `${name} is now ${role}.` : `${name}'s access is off.`,
        href: '/settings/staff',
      },
    });
  }

  /** Someone whose access was turned off gets the same role again. */
  private async askToReturn(me: StaffMember, m: StaffMember, reason?: string) {
    const why = reason?.trim();
    if (!why) throw new BadRequestException('Say why they need access again');
    const name = personName(m.user) ?? 'Staff';
    const role = roleName(m);
    await this.approvals.raise(me, {
      kind: 'access',
      title: `Turn ${name}'s ${role} access back on`,
      reason: why,
      itemType: 'staff',
      itemId: m.userId,
      item: name,
      data: { userId: m.userId, on: true },
      detail: {
        groups: [
          { title: 'Access', rows: [['Role', role], ['Cities', 'All cities'], ['Now', 'Their access is off']] },
          { title: 'Checks', rows: [['Two-step login', 'Needed before they can do anything']] },
        ],
        approve: { title: `Turn ${name}'s access back on?`, text: `${name} can sign in as ${role} straight away.`, action: 'Turn on again' },
        back: { title: `Keep ${name}'s access off?`, text: 'Nothing changes. Whoever asked sees your reason.' },
        meanwhile: `${name} can't sign in until another Super admin approves.`,
        done: `${name} can sign in as ${role} again.`,
        href: '/settings/staff',
      },
    });
  }

  private async change(userId: string, seat: Seat) {
    await this.ds.getRepository(StaffMember).update(userId, { ...seat, ...(highRole(seat) ? { needsTwoStep: true } : {}) });
  }

  private async keepOneSuper(userId: string) {
    const others = (await this.staff.everyone()).filter((m) => m.active && m.role === 'super_admin' && m.userId !== userId);
    if (!others.length) throw new ConflictException('TuCasa needs at least one Super admin');
  }

  private async openInvite(me: StaffMember, id: string) {
    const invite = await this.ds.getRepository(StaffInvite).findOneBy({ id, status: In(['waiting', 'sent']) });
    if (!invite) throw new NotFoundException('Invite not found');
    if (!this.mayManage(me, invite)) throw new ForbiddenException('Only a Super admin can change this invite');
    return invite;
  }

  private async byToken(token: string) {
    const i = await this.ds.getRepository(StaffInvite).findOneBy({ tokenHash: fingerprint(token), status: 'sent' });
    if (!i || !i.expiresAt || i.expiresAt < new Date()) throw new NotFoundException({ code: 'INVITE_GONE', message: 'This invite has run out or been used. Ask for a new one.' });
    return i;
  }

  private async send(id: string) {
    const token = randomBytes(32).toString('base64url');
    const repo = this.ds.getRepository(StaffInvite);
    await repo.update(id, { status: 'sent', tokenHash: fingerprint(token), expiresAt: new Date(Date.now() + INVITE_DAYS * DAY) });
    const i = await repo.findOneByOrFail({ id });
    await this.mail.sendAgentNotice(
      i.email,
      'Your invite to work on TuCasa',
      [`Hi ${i.name}, you've been added to TuCasa's staff as ${roleName(i)}.`, `Choose a password to get in. This link works once and runs out in ${INVITE_DAYS} days.`],
      { url: `${adminSiteUrl()}/join/${token}`, label: 'Choose a password' },
    );
  }
}
