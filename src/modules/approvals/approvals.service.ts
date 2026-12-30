import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In, MoreThanOrEqual, Not } from 'typeorm';
import { Approval, type ApprovalDetail, type ApprovalKind } from '@entities/staff/approval.entity';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { adminSiteUrl } from '@/common/utils/site';
import { personName } from '@/common/utils/format';
import { MailService } from '@/modules/mail/mail.service';
import { roleName } from '@/modules/staff/staff-powers';
import { StaffService, type LogEntry } from '@/modules/staff/staff.service';
import { APPROVALS, APPROVER_NAME, mayApprove } from './approval-rules';

export interface NewApproval {
  kind: ApprovalKind;
  title: string;
  detail: ApprovalDetail;
  data?: Record<string, any>;
  reason?: string | null;
  amountKobo?: number | null;
  itemType: LogEntry['itemType'];
  itemId?: string | null;
  item?: string | null;
  zoneId?: string | null;
  /** The accounts it's about, when the item can't tell us. */
  about?: string[];
}

export interface ApprovalHandler {
  /** Does it. If this throws, the approval stays waiting. */
  approve(a: Approval, by: StaffMember): Promise<void>;
  /** Tidies up when it's sent back or taken back. */
  drop?(a: Approval, status: 'sent_back' | 'taken_back'): Promise<void>;
}

const DAY = 86_400_000;

/** The second person. Each kind says how to carry itself out; this decides who may say yes. */
@Injectable()
export class ApprovalsService {
  private readonly handlers = new Map<ApprovalKind, ApprovalHandler>();

  constructor(
    private readonly ds: DataSource,
    private readonly staff: StaffService,
    private readonly mail: MailService,
  ) {}

  handle(kind: ApprovalKind, handler: ApprovalHandler) {
    this.handlers.set(kind, handler);
  }

  private repo(em: EntityManager = this.ds.manager) {
    return em.getRepository(Approval);
  }

  async raise(by: StaffMember | null, n: NewApproval): Promise<Approval> {
    const others = (await this.staff.everyone()).filter((m) => m.userId !== by?.userId && mayApprove(m, n.kind));
    if (!others.length) throw new ConflictException({ code: 'NO_APPROVER', message: `Nobody else can approve this yet. Add ${APPROVER_NAME[APPROVALS[n.kind].by]} first, in Settings, Staff.` });
    if (n.itemId && (await this.waitingFor(n.kind, n.itemId))) throw new ConflictException({ code: 'ALREADY_WAITING', message: 'This is already waiting for approval.' });
    const { item, about, ...rest } = n;
    const saved = await this.repo().save(
      this.repo().create({ ...rest, data: { ...n.data, item: item ?? null, about }, amountKobo: n.amountKobo != null ? String(n.amountKobo) : null, raisedById: by?.userId ?? null }),
    );
    await this.staff.log(by, { did: `Asked for approval: ${n.title}`, itemType: n.itemType, itemId: n.itemId ?? saved.id, item: item ?? n.title, why: n.reason, zoneId: n.zoneId, about });
    void this.email(others, `Waiting on you: ${n.title}`, [`${by ? personName(by.user) : 'TuCasa'} asked for this and it needs a second person.`, ...(n.reason ? [`Reason: ${n.reason}`] : [])], saved.id, n.kind === 'refund' ? 'staff_refund' : n.kind === 'payouts' ? 'staff_payouts' : undefined);
    return saved;
  }

  waitingFor(kind: ApprovalKind, itemId: string) {
    return this.repo().findOne({ where: { kind, itemId, status: 'waiting' } });
  }

  /** The newest one for this item, for its own page: waiting, approved or sent back. */
  async latestFor(me: StaffMember, kind: ApprovalKind, itemId: string) {
    const a = await this.repo().findOne({ where: { kind, itemId }, order: { createdAt: 'DESC' } });
    return a ? (await this.rows(me, [a]))[0] : null;
  }

  async list(me: StaffMember) {
    const [waiting, decided] = await Promise.all([
      this.repo().find({ where: { status: 'waiting' }, order: { createdAt: 'ASC' } }),
      this.repo().find({ where: { status: Not(In(['waiting', 'taken_back'])), decidedAt: MoreThanOrEqual(new Date(Date.now() - 7 * DAY)) }, order: { decidedAt: 'DESC' } }),
    ]);
    const mine = (a: Approval) => a.raisedById !== me.userId && mayApprove(me, a.kind);
    const [onYou, onOthers, done] = await Promise.all([
      this.rows(me, waiting.filter(mine)),
      this.rows(me, waiting.filter((a) => !mine(a) && this.maySee(me, a))),
      this.rows(me, decided.filter((a) => this.maySee(me, a))),
    ]);
    return { onYou, onOthers, decided: done, rules: Object.entries(APPROVALS).map(([kind, r]) => ({ kind, what: r.what, raisedBy: r.raisedBy, approver: r.by === 'super' ? 'Super admin' : r.by === 'head' ? 'Head of ops or Super admin' : 'Finance or Super admin' })) };
  }

  /** Super admins, Heads of ops, Finance and Read-only see them all; everyone else their own. */
  private maySee(me: StaffMember, a: Approval) {
    return a.raisedById === me.userId || mayApprove(me, a.kind) || me.role === 'super_admin' || me.role === 'read_only' || me.role === 'finance' || me.headOfOps;
  }

  async one(me: StaffMember, id: string) {
    const a = await this.repo().findOneBy({ id });
    if (!a || !this.maySee(me, a)) throw new NotFoundException('Approval not found');
    const history = await this.staff.history(a.itemType, a.itemId ?? a.id);
    return { ...(await this.rows(me, [a]))[0], detail: a.detail, history };
  }

  async decide(me: StaffMember, id: string, yes: boolean, note: string | null) {
    if (!yes && !note) throw new BadRequestException('Say why, so they can fix it');
    const a = await this.ds.transaction(async (em) => {
      const row = await this.repo(em).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!row) throw new NotFoundException('Approval not found');
      if (row.raisedById === me.userId) throw new ForbiddenException("You asked for this, so you can't approve it");
      if (!mayApprove(me, row.kind)) throw new ForbiddenException(`Only ${APPROVER_NAME[APPROVALS[row.kind].by]} can decide this`);
      if (row.status !== 'waiting') throw new ConflictException({ code: 'ALREADY_DECIDED', message: 'Someone has already decided this.' });
      row.status = yes ? 'approved' : 'sent_back';
      row.decidedById = me.userId;
      row.decidedAt = new Date();
      row.note = note;
      return this.repo(em).save(row);
    });
    const handler = this.handlers.get(a.kind);
    if (yes) {
      try {
        if (!handler) throw new Error(`No handler for ${a.kind}`);
        await handler.approve(a, me);
      } catch (err) {
        // Nothing happened, so it goes back to waiting.
        await this.repo().update(a.id, { status: 'waiting', decidedById: null, decidedAt: null, note: null });
        throw err;
      }
    } else await handler?.drop?.(a, 'sent_back');
    await this.staff.log(me, { did: `${yes ? 'Approved' : 'Sent back'}: ${a.title}`, itemType: a.itemType as LogEntry['itemType'], itemId: a.itemId ?? a.id, item: a.data.item ?? a.title, why: note, zoneId: a.zoneId, about: a.data.about });
    const asker = await this.staff.person(a.raisedById);
    if (asker) void this.email([asker], `${yes ? 'Approved' : 'Sent back'}: ${a.title}`, [`${personName(me.user)} ${yes ? 'approved' : 'sent back'} what you asked for.`, ...(note ? [`They said: ${note}`] : [])], a.id);
    return this.one(me, id);
  }

  async takeBack(me: StaffMember, id: string) {
    const a = await this.repo().findOneBy({ id });
    if (!a) throw new NotFoundException('Approval not found');
    if (a.raisedById !== me.userId) throw new ForbiddenException('Only the person who asked can take it back');
    const { affected } = await this.repo().update({ id, status: 'waiting' }, { status: 'taken_back', decidedAt: new Date() });
    if (!affected) throw new ConflictException({ code: 'ALREADY_DECIDED', message: 'Someone has already decided this.' });
    await this.handlers.get(a.kind)?.drop?.(a, 'taken_back');
    await this.staff.log(me, { did: `Took back: ${a.title}`, itemType: a.itemType as LogEntry['itemType'], itemId: a.itemId ?? a.id, item: a.data.item ?? a.title, zoneId: a.zoneId, about: a.data.about });
    return this.one(me, id);
  }

  private async rows(me: StaffMember, list: Approval[]) {
    if (!list.length) return [];
    const everyone = await this.staff.everyone();
    const who = (id: string | null) => {
      const m = id ? everyone.find((x) => x.userId === id) : null;
      return m ? { userId: m.userId, name: personName(m.user) ?? 'Staff', role: roleName(m) } : null;
    };
    return list.map((a) => {
      const by = APPROVALS[a.kind].by;
      const others = everyone.filter((m) => mayApprove(m, a.kind) && m.userId !== a.raisedById);
      const named = by === 'head' ? others.filter((m) => m.headOfOps) : by === 'finance' ? others.filter((m) => m.role === 'finance') : [];
      return {
        id: a.id,
        kind: a.kind,
        label: APPROVALS[a.kind].label,
        title: a.title,
        amountKobo: a.amountKobo != null ? Number(a.amountKobo) : null,
        reason: a.reason,
        status: a.status,
        raisedBy: who(a.raisedById),
        raisedAt: a.createdAt,
        decidedBy: who(a.decidedById),
        decidedAt: a.decidedAt,
        note: a.note,
        href: a.detail.href ?? null,
        meanwhile: a.detail.meanwhile,
        done: a.detail.done,
        /** "Head of ops", "another Super admin" */
        waitingOn: by === 'super' ? (who(a.raisedById)?.role === 'Super admin' ? 'another Super admin' : 'a Super admin') : APPROVER_NAME[by],
        /** "Adaeze Okoro or a Super admin" */
        whoCan: by === 'super' ? 'Any other Super admin' : [...named.map((m) => personName(m.user)), 'a Super admin'].join(' or '),
        canDecide: a.status === 'waiting' && a.raisedById !== me.userId && mayApprove(me, a.kind),
        canTakeBack: a.status === 'waiting' && a.raisedById === me.userId,
      };
    });
  }

  private async email(to: StaffMember[], subject: string, lines: string[], id: string, kind?: string) {
    for (const m of to) if (m.user?.email) await this.mail.sendAgentNotice(m.user.email, subject, lines, { url: `${adminSiteUrl()}/settings/approvals/${id}`, label: 'Open it' }, undefined, false, kind).catch(() => undefined);
  }
}
