import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StaffLog } from '@entities/staff/staff-log.entity';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { looksLike, typedParts } from '@/modules/desk/sql';
import { StaffService } from '@/modules/staff/staff.service';
import type { ActivityQueryDto } from './staff-team.dto';

const PAGE = 30;
const MOST_IN_A_FILE = 10_000;

/** Which entries each chip shows. */
const GROUPS: Record<NonNullable<ActivityQueryDto['group']>, string[]> = {
  money: ['money', 'payment', 'allocation', 'payout', 'refund', 'refund_case'],
  homes: ['home', 'visit', 'flag', 'charge_report', 'inspection', 'missed', 'repair'],
  people: ['user', 'landlord', 'agent', 'agent_request', 'assignment', 'code', 'pause', 'review', 'living', 'report', 'help', 'booking'],
  staff: ['staff', 'area', 'setting', 'export'],
};

/** What each choice in the role filter is called in the log. */
const ROLES: Record<string, string[]> = { super_admin: ['Super admin'], ops: ['Ops', 'City lead', 'Head of ops'], city_lead: ['City lead'], head_of_ops: ['Head of ops'], finance: ['Finance'], support: ['Support'], read_only: ['Read-only'] };

const cell = (v: unknown) => {
  const s = String(v ?? '');
  // A leading = + - @ would run as a formula in a spreadsheet.
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

/** What staff did. Nobody can change or delete an entry. */
@Injectable()
export class ActivityService {
  constructor(
    @InjectRepository(StaffLog) private readonly logs: Repository<StaffLog>,
    private readonly staff: StaffService,
  ) {}

  async list(me: StaffMember, q: ActivityQueryDto) {
    const page = q.page ?? 1;
    const [rows, total] = await (await this.query(me, q)).skip((page - 1) * PAGE).take(PAGE).getManyAndCount();
    return { items: await this.staff.withWho(rows), total, page, limit: PAGE };
  }

  async export(me: StaffMember, q: ActivityQueryDto): Promise<string> {
    const rows = await this.staff.withWho(await (await this.query(me, q)).take(MOST_IN_A_FILE).getMany());
    await this.staff.log(me, { did: `Downloaded the activity log, ${rows.length} ${rows.length === 1 ? 'entry' : 'entries'}`, itemType: 'export' });
    return [
      ['When', 'Who', 'Role', 'Covers', 'What they did', 'Item', 'Reason'].map(cell).join(','),
      ...rows.map((r) => [r.at.toISOString(), r.name, r.role, r.covers, r.did, r.item, r.why].map(cell).join(',')),
    ].join('\r\n');
  }

  /** Who may be picked in the filter: the same people whose entries they see. */
  async people(me: StaffMember) {
    const ids = await this.whose(me);
    return (await this.staff.everyone()).filter((m) => !ids || ids.includes(m.userId));
  }

  /** Null: everyone. Head of ops sees all Ops staff, a City lead their own team, the rest only themselves. */
  private async whose(me: StaffMember): Promise<string[] | null> {
    if (me.role === 'super_admin' || me.role === 'read_only') return null;
    if (me.role !== 'ops' || !(me.headOfOps || me.cityLead)) return [me.userId];
    const ops = (await this.staff.everyone()).filter((m) => m.role === 'ops');
    return ops.filter((m) => m.userId === me.userId || me.headOfOps || (!m.headOfOps && m.zoneIds.some((z) => me.zoneIds.includes(z)))).map((m) => m.userId);
  }

  private async query(me: StaffMember, q: ActivityQueryDto) {
    const qb = this.logs.createQueryBuilder('l').orderBy('l.createdAt', 'DESC');
    const ids = await this.whose(me);
    if (ids) qb.andWhere('l.staffId IN (:...ids)', { ids });
    if (me.role === 'ops' && !me.headOfOps) qb.andWhere('(l.zoneId IS NULL OR l.zoneId IN (:...mine))', { mine: me.zoneIds.length ? me.zoneIds : [''] });
    if (q.group) qb.andWhere('l.itemType IN (:...types)', { types: GROUPS[q.group] });
    if (q.staffId) qb.andWhere('l.staffId = :staffId', { staffId: q.staffId });
    if (q.zoneId) qb.andWhere('l.zoneId = :zoneId', { zoneId: q.zoneId });
    if (q.role) {
      const has = (await this.staff.everyone()).filter((m) => (q.role === 'city_lead' ? m.cityLead && !m.headOfOps : q.role === 'head_of_ops' ? m.headOfOps : m.role === q.role));
      // By the role they had then. Older entries don't say, so those go by their role now.
      qb.andWhere('(l.staffRole IN (:...roles) OR (l.staffRole IS NULL AND l.staffId IN (:...has)))', { roles: ROLES[q.role], has: has.length ? has.map((m) => m.userId) : ['00000000-0000-0000-0000-000000000000'] });
    }
    // Days are Lagos days.
    if (q.from) qb.andWhere(`l.createdAt >= (CAST(:from AS date)::timestamp AT TIME ZONE 'Africa/Lagos')`, { from: q.from.slice(0, 10) });
    if (q.to) qb.andWhere(`l.createdAt < ((CAST(:to AS date) + 1)::timestamp AT TIME ZONE 'Africa/Lagos')`, { to: q.to.slice(0, 10) });
    if (q.search?.trim()) {
      const [words] = typedParts(q.search);
      qb.andWhere(looksLike(['l.did', 'l.item', 'l.staffName'], ':words'), { words });
    }
    return qb;
  }
}
