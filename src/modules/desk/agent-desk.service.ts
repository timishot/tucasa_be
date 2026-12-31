import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { randomInt } from 'crypto';
import { DataSource, Repository } from 'typeorm';
import type { Users } from '@database/entities';
import { AgentCode } from '@entities/agent/agent-code.entity';
import { AgentProfile, AgentStatus } from '@entities/agent/agent-profile.entity';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { siteUrl } from '@/common/utils/site';
import { AgentJoiningService } from '@/modules/agents/agent-joining.service';
import { AgentsService } from '@/modules/agents/agents.service';
import { MailService } from '@/modules/mail/mail.service';
import { DocumentsService } from '@/modules/minio/documents.service';
import { zonesSeen } from '@/modules/staff/staff-powers';
import { StaffService } from '@/modules/staff/staff.service';
import type { CodeDto, GiveAgentDto, MeetDto, MetDto } from './desk.dto';
import { idCheckOf, personAs } from './sql';

const DAY = 86_400_000;
const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const NAME = personAs('u');
const WHEN = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Lagos' });
/** Their ID was looked at when Ops met them, or in the queue. */
export const APPLICANT_ID = `CASE WHEN g."idCheckedAt" IS NOT NULL THEN 'checked' WHEN COALESCE(${idCheckOf()}, 'none') <> 'none' THEN ${idCheckOf()} WHEN g."idDocumentUrl" IS NOT NULL THEN 'waiting' ELSE 'none' END`;

/** Taking on agents: invite codes, meeting applicants, deciding, and giving landlords an agent. */
@Injectable()
export class AgentDeskService {
  constructor(
    private readonly ds: DataSource,
    @InjectRepository(AgentCode) private readonly codes: Repository<AgentCode>,
    private readonly staff: StaffService,
    private readonly agents: AgentsService,
    private readonly mail: MailService,
    private readonly documents: DocumentsService,
    private readonly joining: AgentJoiningService,
  ) {}

  // ─── Applications ────────────────────────────────────────

  /** The zones their own words name. One we can't place is everyone's. */
  async zonesIn(areas: string | null): Promise<string[]> {
    const said = String(areas ?? '').toLowerCase();
    return (await this.staff.allZones()).filter((z) => [z.city, ...z.places].some((x) => said.includes(x.toLowerCase()))).map((z) => z.id);
  }

  async application(me: StaffMember, id: string) {
    const [a] = await this.ds.query(
      `SELECT g."id", g."userId", ${NAME} AS "name", u."email", u."image", COALESCE(g."phoneNumber", u."phoneNumber") AS "phone", g."areas", g."experience", g."bio", g."status"::text AS "status", g."rejectionReason", g."createdAt",
              c."code", ${APPLICANT_ID} AS "identity", g."idDocumentUrl" IS NOT NULL AS "hasId", g."meetAt", g."meetPlace", g."metAt", g."metNote", ${personAs('w')} AS "metBy"
         FROM "agent_profile" g JOIN "user" u ON u."id" = g."userId" LEFT JOIN "agent_code" c ON c."id" = g."codeId" LEFT JOIN "user" w ON w."id" = COALESCE(g."metById", g."meetById")
        WHERE g."id" = $1 AND g."kind"::text = 'tucasa'`,
      [id],
    );
    if (!a) throw new NotFoundException('No application with this link');
    const zoneIds = await this.zonesIn(a.areas);
    const seen = zonesSeen(me);
    if (seen && zoneIds.length && !zoneIds.some((z) => seen.includes(z))) throw new ForbiddenException('This person wants to work outside your zones');
    return { ...a, zoneIds, history: await this.staff.historyOf(me, a.userId) };
  }

  private async waiting(me: StaffMember, id: string) {
    const a = await this.application(me, id);
    if (a.status !== AgentStatus.PENDING) throw new ConflictException('This application has already been answered');
    return a;
  }

  private write(me: StaffMember, a: { id: string; name: string; zoneIds: string[] }, did: string, why?: string) {
    return this.staff.log(me, { did, itemType: 'agent', itemId: a.id, item: a.name, zoneId: a.zoneIds[0] ?? null, ...(why && { why }) });
  }

  /** The photo of the ID they sent. Opening it is written down. */
  async idPhoto(me: StaffMember, id: string) {
    const a = await this.application(me, id);
    const p = await this.ds.getRepository(AgentProfile).findOne({ where: { id }, select: { id: true, idDocumentUrl: true } });
    if (!p?.idDocumentUrl) throw new NotFoundException('They have not sent an ID yet');
    await this.write(me, a, `Opened the ID photo for ${a.name}`);
    return { url: await this.documents.open(p.idDocumentUrl) };
  }

  async meet(me: StaffMember, id: string, dto: MeetDto) {
    const a = await this.waiting(me, id);
    if (a.metAt) throw new ConflictException('Someone has already met them');
    const at = new Date(dto.at);
    if (+at < Date.now()) throw new BadRequestException('Pick a time that is still to come');
    await this.ds.getRepository(AgentProfile).update(id, { meetAt: at, meetPlace: dto.place.trim(), meetById: me.userId });
    const when = WHEN.format(at);
    await this.write(me, a, `Booked a meeting with ${a.name} for ${when}`);
    void this.mail
      .sendAgentNotice(a.email, 'Meet TuCasa about your application', [`We'd like to meet you on ${when}, at ${dto.place.trim()}.`, 'Bring the ID you sent us. If the time doesn\'t work, write to us from the Contact us page.'])
      .catch(() => undefined);
    return this.application(me, id);
  }

  async met(me: StaffMember, id: string, dto: MetDto) {
    const a = await this.waiting(me, id);
    const now = new Date();
    await this.ds.getRepository(AgentProfile).update(id, { metAt: now, metById: me.userId, metNote: dto.note?.trim() || null, idCheckedAt: dto.idMatches ? now : null, idCheckedById: dto.idMatches ? me.userId : null });
    await this.write(me, a, `Met ${a.name} in person. ${dto.idMatches ? 'The ID matches' : "The ID doesn't match"}`, dto.note?.trim());
    return this.application(me, id);
  }

  async approve(me: StaffMember, id: string) {
    const a = await this.waiting(me, id);
    if (!a.metAt) throw new ConflictException('Someone from Ops has to meet them first');
    if (a.identity !== 'checked') throw new ConflictException('Their ID has to be checked first');
    await this.joining.approveApplication(id, me.userId);
    await this.write(me, a, `Approved ${a.name}'s agent application`);
    return this.application(me, id);
  }

  async reject(me: StaffMember, id: string, why: string) {
    const a = await this.waiting(me, id);
    await this.joining.rejectApplication(id, me.userId, why.trim());
    await this.write(me, a, `Turned down ${a.name}'s agent application`, why.trim());
    return this.application(me, id);
  }

  // ─── Invite codes ────────────────────────────────────────

  async codeList() {
    return this.ds.query(
      `SELECT c."id", c."code", c."note", c."email", c."maxUses", c."uses", c."expiresAt", c."createdAt", ${NAME} AS "createdBy",
              CASE WHEN c."uses" >= c."maxUses" THEN 'used' WHEN c."offAt" IS NOT NULL THEN 'off' WHEN c."expiresAt" < now() THEN 'expired' ELSE 'active' END AS "step"
         FROM "agent_code" c LEFT JOIN "user" u ON u."id" = c."createdById" ORDER BY c."createdAt" DESC LIMIT 300`,
    );
  }

  async makeCode(me: StaffMember, dto: CodeDto) {
    const email = dto.email?.trim().toLowerCase() || null;
    if (email) {
      const [taken] = await this.ds.query(`SELECT 1 FROM "agent_profile" g JOIN "user" u ON u."id" = g."userId" WHERE LOWER(u."email") = $1 AND g."kind"::text = 'tucasa' AND g."status"::text IN ('active', 'pending', 'suspended')`, [email]);
      if (taken) throw new ConflictException('This person is already an agent, or has applied');
    }
    let code = '';
    do code = `TUCASA-${Array.from({ length: 6 }, () => LETTERS[randomInt(LETTERS.length)]).join('')}`;
    while (await this.codes.exist({ where: { code } }));
    const c = await this.codes.save(
      this.codes.create({ code, note: dto.note?.trim() || null, email, areas: dto.areas?.trim() || null, maxUses: email ? 1 : (dto.maxUses ?? 1), createdById: me.userId, expiresAt: new Date(Date.now() + (dto.days ?? 14) * DAY) }),
    );
    const link = `${siteUrl()}/sign-up?next=${encodeURIComponent(`/onboarding/agent?code=${code}`)}`;
    await this.staff.log(me, { did: email ? `Invited ${c.note ?? email} to be an agent` : `Made invite code ${code}${c.note ? ` for ${c.note}` : ''}`, itemType: 'code', itemId: c.id, item: code });
    if (email)
      await this.mail.sendAgentNotice(email, 'Become a TuCasa agent', [`${c.note ? `Hello ${c.note.split(' ')[0]}. ` : ''}TuCasa would like you to look after homes${c.areas ? ` in ${c.areas}` : ''}. Agents earn 10% of the rent.`, `Your invite code is ${code}. It works once. We'll meet you and check your ID before you start.`], { url: link, label: 'Apply now' });
    return { id: c.id, code, link, expiresAt: c.expiresAt, email };
  }

  async codeOff(me: StaffMember, id: string) {
    const c = await this.codes.findOneBy({ id });
    if (!c) throw new NotFoundException('Code not found');
    if (c.offAt) throw new ConflictException('This code is already off');
    if (c.uses >= c.maxUses) throw new ConflictException('This code has been used');
    await this.codes.update(id, { offAt: new Date() });
    await this.staff.log(me, { did: `Turned off invite code ${c.code}`, itemType: 'code', itemId: id, item: c.code });
    return { ok: true };
  }

  // ─── An agent for a landlord ─────────────────────────────

  /** Gives a landlord an agent, or a new one in place of another. The new one starts before the old one stops. */
  async give(user: Users, landlordId: string, dto: GiveAgentDto) {
    const [request] = await this.ds.query(`SELECT "id" FROM "agent_request" WHERE "landlordId" = $1 AND "status"::text = 'open' LIMIT 1`, [landlordId]);
    let homes: string[] | undefined;
    if (dto.replaces) {
      const [old] = await this.ds.query(`SELECT "propertyIds", "agentId" FROM "agent_assignment" WHERE "id" = $1 AND "landlordId" = $2 AND "status" = 'active'`, [dto.replaces, landlordId]);
      if (!old) throw new ConflictException('That agent no longer works for this landlord');
      if (old.agentId === dto.agentId) throw new ConflictException('Pick a different agent');
      homes = old.propertyIds ?? undefined;
    }
    if (request && !dto.replaces) await this.agents.assignRequest(request.id, dto.agentId, user.id);
    else await this.agents.assignTucasaAgent({ landlordId, agentId: dto.agentId, propertyIds: homes }, user.id);
    if (dto.replaces) await this.agents.endAssignment(dto.replaces, user);
    return { ok: true };
  }
}
