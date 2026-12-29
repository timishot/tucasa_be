import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'crypto';
import { DataSource, In, Repository } from 'typeorm';
import { Role, Users } from '@database/entities';
import {
  IdentityCheck,
  IdentityCheckStatus,
  type IdentityDocument,
  type IdentityFile,
  type IdentitySide,
} from '@entities/auth/identity-check.entity';
import { AgentKind, AgentProfile, AgentStatus } from '@entities/agent/agent-profile.entity';
import { LandlordVerification, VerificationStatus } from '@entities/landlord/landlord-verification.entity';
import { NAME_LOCKED } from '@/common/utils/name-lock';
import { ListIdentityChecksDto, RejectIdentityCheckDto } from '@/common/dto/identity-check.dto';
import { agentSiteUrl } from '@/common/utils/site';
import { idFileType, type UploadedDocument } from '@/common/utils/file-type';
import { MailService } from '@/modules/mail/mail.service';
import { MinioService } from '@/modules/minio/minio.service';
import { TenantNewsService } from '@/modules/notifications/tenant-news.service';
import { ACCOUNT_REASONS, DOCUMENT_LABEL, SIDES_NEEDED, blockedMessage, reasonText, type MissingCheck } from './identity-rules';

/** While it's being checked, and after, the ID and the name it proves can't change. */
const SETTLED = [IdentityCheckStatus.PENDING, IdentityCheckStatus.VERIFIED];

const fullName = (u: Pick<Users, 'firstName' | 'lastName'>) => [u.firstName, u.lastName].filter(Boolean).join(' ').trim();

/**
 * The three checks every tenant needs (email, phone, ID) before they ask to
 * book, book an inspection, pay or message. TuCasa staff look at the ID.
 */
@Injectable()
export class IdentityCheckService {
  private readonly logger = new Logger(IdentityCheckService.name);

  constructor(
    @InjectRepository(IdentityCheck)
    private readonly checks: Repository<IdentityCheck>,
    @InjectRepository(Users)
    private readonly users: Repository<Users>,
    private readonly dataSource: DataSource,
    private readonly files: MinioService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
    private readonly news: TenantNewsService,
  ) {}

  // ─── The tenant ──────────────────────────────────────────

  async status(userId: string) {
    const user = await this.userOrFail(userId);
    const check = await this.checks.findOne({ where: { userId } });
    const application = await this.sentWithApplication(user);
    return {
      emailVerified: user.emailVerified,
      phoneVerified: user.phoneNumberVerified,
      /** none: nothing sent. draft: photos added but not sent. */
      state: application
        ? application === AgentStatus.ACTIVE ? IdentityCheckStatus.VERIFIED : IdentityCheckStatus.PENDING
        : check && (check.status !== IdentityCheckStatus.DRAFT || check.files.length) ? check.status : 'none',
      documentType: check?.documentType ?? null,
      files: (check?.files ?? []).map(({ side, name, size }) => ({ side, name, size })),
      reasonCode: check?.reasonCode ?? null,
      reason: check?.reason ?? null,
      sentAt: check?.sentAt ?? null,
    };
  }

  /** Adds or replaces one photo. Choosing another ID, or trying again, drops the photos already there. */
  async addFile(userId: string, documentType: IdentityDocument, side: IdentitySide, file?: UploadedDocument) {
    if (!file?.buffer?.length) throw new BadRequestException('Add a photo of your ID');
    const kind = idFileType(file.buffer);
    if (!kind) throw new BadRequestException('Use a JPG, PNG or PDF');
    if (!SIDES_NEEDED[documentType].includes(side)) throw new BadRequestException('This ID needs one photo only');

    await this.checks.createQueryBuilder().insert().values({ userId }).orIgnore().execute();
    const key = `identity/${userId}/${randomUUID()}.${kind.ext}`;
    const added: IdentityFile = { side, key, name: file.originalname.slice(-120), size: file.buffer.length, type: kind.type };
    await this.files.putPrivate(key, file.buffer, kind.type);

    let dropped: string[];
    try {
      dropped = await this.change(userId, (check) => {
        if (SETTLED.includes(check.status)) throw new ConflictException('Your ID has already been sent');
        const startAgain = check.status === IdentityCheckStatus.REJECTED || check.documentType !== documentType;
        const kept = startAgain ? [] : check.files.filter((f) => f.side !== side);
        const old = check.files.filter((f) => !kept.includes(f)).map((f) => f.key);
        Object.assign(check, {
          status: IdentityCheckStatus.DRAFT,
          documentType,
          files: [...kept, added],
          reasonCode: null,
          reason: null,
        });
        return old;
      });
    } catch (err) {
      await this.files.removePrivate([key]);
      throw err;
    }
    await this.files.removePrivate(dropped);
    return this.status(userId);
  }

  async send(userId: string) {
    const user = await this.userOrFail(userId);
    if (!user.emailVerified) throw new BadRequestException('Check your email first');
    if (!user.phoneNumberVerified) throw new BadRequestException('Check your phone number first');
    if (!user.firstName || !user.lastName || !user.dateOfBirth)
      throw new BadRequestException('Add your full name and date of birth to your profile first');
    await this.change(userId, (check) => {
      if (SETTLED.includes(check.status)) return;
      const sides = check.files.map((f) => f.side);
      // A clear photo turned down only for the name or birthday can go again once the account is fixed.
      const samePhotoWillDo = !!check.reasonCode && ACCOUNT_REASONS.includes(check.reasonCode);
      const ready = check.status === IdentityCheckStatus.DRAFT || samePhotoWillDo;
      if (!ready || !check.documentType || !SIDES_NEEDED[check.documentType].every((s) => sides.includes(s)))
        throw new BadRequestException('Add a photo of your ID first');
      Object.assign(check, {
        status: IdentityCheckStatus.PENDING,
        reasonCode: null,
        reason: null,
        sentAt: new Date(),
        checkedAt: null,
        checkedBy: null,
      });
    });
    return this.status(userId);
  }

  // ─── Who may go on ───────────────────────────────────────

  /** What a tenant still has to do. Landlords, agents and staff have their own checks. */
  async missing(userId: string): Promise<{ missing: MissingCheck[]; idBeingChecked: boolean }> {
    const user = await this.userOrFail(userId);
    if (user.role !== Role.TENANT) return { missing: [], idBeingChecked: false };
    return this.missingFor(user);
  }

  /**
   * The same for anyone asking about a home that isn't theirs. Choosing "landlord" or "agent" at
   * sign-up doesn't skip the checks; having passed their own does.
   */
  async missingToAsk(userId: string): Promise<{ missing: MissingCheck[]; idBeingChecked: boolean }> {
    const user = await this.userOrFail(userId);
    if (user.role === Role.ADMIN) return { missing: [], idBeingChecked: false };
    const asTenant = await this.missingFor(user);
    if (user.role === Role.TENANT || !asTenant.missing.length) return asTenant;
    const own = await this.dataSource.getRepository(LandlordVerification).findOne({ where: { landlord: { userId } } });
    const idDone = own?.identityVerificationStatus === VerificationStatus.VERIFIED || (await this.sentWithApplication(user)) === AgentStatus.ACTIVE;
    const phoneDone = own?.phoneVerificationStatus === VerificationStatus.VERIFIED;
    return {
      missing: asTenant.missing.filter((m) => !(m === 'id' && idDone) && !(m === 'phone' && phoneDone)),
      idBeingChecked: asTenant.idBeingChecked || (own?.identityVerificationStatus === VerificationStatus.PENDING && !!own.identityDocumentUrl),
    };
  }

  private async missingFor(user: Users): Promise<{ missing: MissingCheck[]; idBeingChecked: boolean }> {
    const check = await this.checks.findOne({ where: { userId: user.id } });
    const missing: MissingCheck[] = [];
    if (!user.emailVerified) missing.push('email');
    if (!user.phoneNumberVerified) missing.push('phone');
    if (check?.status !== IdentityCheckStatus.VERIFIED) missing.push('id');
    return { missing, idBeingChecked: check?.status === IdentityCheckStatus.PENDING };
  }

  /** Stops a tenant who hasn't finished their checks. `doing` ends the sentence "before you …". */
  async assertReady(userId: string, doing: string): Promise<void> {
    this.stopIf(await this.missing(userId), doing);
  }

  /** The same, for anyone asking about a home that isn't theirs. */
  async assertReadyToAsk(userId: string, doing: string): Promise<void> {
    this.stopIf(await this.missingToAsk(userId), doing);
  }

  private stopIf({ missing, idBeingChecked }: { missing: MissingCheck[]; idBeingChecked: boolean }, doing: string) {
    if (missing.length)
      throw new ForbiddenException({
        statusCode: 403,
        error: 'Forbidden',
        code: 'CHECKS_NEEDED',
        message: blockedMessage(missing, idBeingChecked, doing),
      });
  }

  /** Stops an agent whose ID isn't checked from answering tenants. */
  async assertAgent(user: Pick<Users, 'id' | 'role'>): Promise<void> {
    if (user.role !== Role.AGENT || (await this.sentWithApplication(user)) === AgentStatus.ACTIVE) return;
    const check = await this.checks.findOne({ where: { userId: user.id } });
    if (check?.status === IdentityCheckStatus.VERIFIED) return;
    throw new ForbiddenException({
      statusCode: 403,
      error: 'Forbidden',
      code: 'CHECKS_NEEDED',
      message: blockedMessage(['id'], check?.status === IdentityCheckStatus.PENDING, 'answer requests'),
    });
  }

  /** TuCasa's own caretakers send an ID when they apply, and staff read it before taking them on. Says where that application is. */
  private async sentWithApplication({ id, role }: Pick<Users, 'id' | 'role'>): Promise<AgentStatus.ACTIVE | AgentStatus.PENDING | null> {
    if (role !== Role.AGENT) return null;
    const agent = await this.dataSource.getRepository(AgentProfile).findOne({ where: { userId: id, kind: AgentKind.TUCASA } });
    return agent?.status === AgentStatus.ACTIVE || agent?.status === AgentStatus.PENDING ? agent.status : null;
  }

  /** Which of these people have had their ID checked. */
  async checkedAmong(userIds: string[]): Promise<Set<string>> {
    if (!userIds.length) return new Set();
    const rows = await this.checks.find({
      where: { userId: In([...new Set(userIds)]), status: IdentityCheckStatus.VERIFIED },
      select: { id: true, userId: true },
    });
    return new Set(rows.map((r) => r.userId));
  }

  /** Once the ID is sent, the name and birthday it is checked against stay as they are. */
  async nameIsLocked(userId: string): Promise<boolean> {
    const [{ locked }] = await this.dataSource.query(`SELECT ${NAME_LOCKED} AS "locked"`, [userId]);
    return locked;
  }

  // ─── TuCasa staff ────────────────────────────────────────

  async list({ status = IdentityCheckStatus.PENDING, search, page = 1, limit = 20 }: ListIdentityChecksDto) {
    const qb = this.checks
      .createQueryBuilder('c')
      .innerJoinAndSelect('c.user', 'u')
      .where('c.status = :status', { status })
      // Longest wait first; answered ones newest first.
      .orderBy(status === IdentityCheckStatus.PENDING ? 'c.sentAt' : 'c.checkedAt', status === IdentityCheckStatus.PENDING ? 'ASC' : 'DESC')
      .skip((page - 1) * limit)
      .take(limit);
    if (search?.trim())
      qb.andWhere(`(LOWER(u.email) LIKE :q OR LOWER(CONCAT(u."firstName", ' ', u."lastName")) LIKE :q)`, {
        q: `%${search.trim().toLowerCase()}%`,
      });
    const [rows, total] = await qb.getManyAndCount();
    return { data: rows.map((c) => this.forStaff(c)), total, page, limit };
  }

  /** One check, with links to the photos that stop working after five minutes. */
  async open(userId: string) {
    const check = await this.checks.findOne({ where: { userId }, relations: ['user'] });
    if (!check || check.status === IdentityCheckStatus.DRAFT) throw new NotFoundException('ID check not found');
    const files = await Promise.all(
      check.files.map(async ({ side, name, type, key }) => ({ side, name, type, url: await this.files.privateLink(key, type) })),
    );
    return { ...this.forStaff(check), files };
  }

  async approve(userId: string, staffId: string) {
    const { sentAt } = await this.answer(userId, staffId, { status: IdentityCheckStatus.VERIFIED, reasonCode: null, reason: null });
    void this.news.idChecked(userId, sentAt);
    const agent = (await this.userOrFail(userId)).role === Role.AGENT;
    void this.tell(userId, 'Your ID is checked', [agent ? 'You can answer requests now.' : 'Your ID is checked. You can now ask to book any home on TuCasa.'], {
      url: agent ? agentSiteUrl() : this.link('/'),
      label: agent ? 'Open your home page' : 'Find a home',
    });
    return this.open(userId);
  }

  async reject(userId: string, staffId: string, dto: RejectIdentityCheckDto) {
    const user = await this.userOrFail(userId);
    const reason = reasonText(dto.code, { accountName: fullName(user), nameOnId: dto.nameOnId, note: dto.note });
    const { sentAt } = await this.answer(userId, staffId, { status: IdentityCheckStatus.REJECTED, reasonCode: dto.code, reason });
    void this.news.idTurnedDown(userId, sentAt, reason);
    void this.tell(userId, "We couldn't check your ID", [reason, "Your phone is already checked, so you only need to send your ID again."], {
      url: user.role === Role.AGENT ? `${agentSiteUrl()}/profile?section=documents` : this.link('/tenant/id-check'),
      label: 'Send it again',
    });
    return this.open(userId);
  }

  // ─── Helpers ─────────────────────────────────────────────

  private answer(userId: string, staffId: string, set: Pick<IdentityCheck, 'status' | 'reasonCode' | 'reason'>) {
    return this.change(userId, (check) => {
      if (check.status !== IdentityCheckStatus.PENDING) throw new ConflictException('This ID has already been answered');
      return Object.assign(check, set, { checkedAt: new Date(), checkedBy: staffId });
    });
  }

  /** Changes a check while nobody else can: two uploads, or an upload and an answer, never cross. */
  private change<T>(userId: string, edit: (check: IdentityCheck) => T): Promise<T> {
    return this.dataSource.transaction(async (tx) => {
      const check = await tx.findOne(IdentityCheck, { where: { userId }, lock: { mode: 'pessimistic_write' } });
      if (!check) throw new BadRequestException('Add a photo of your ID first');
      const result = edit(check);
      await tx.save(check);
      return result;
    });
  }

  private async userOrFail(userId: string): Promise<Users> {
    const user = await this.users.findOne({ where: { id: userId } });
    if (!user) throw new NotFoundException('Account not found');
    return user;
  }

  private forStaff(c: IdentityCheck) {
    const u = c.user!;
    return {
      userId: c.userId,
      name: fullName(u) || u.email,
      dateOfBirth: u.dateOfBirth ?? null,
      email: u.email,
      phoneNumber: u.phoneNumber ?? null,
      status: c.status,
      documentType: c.documentType,
      documentLabel: c.documentType ? DOCUMENT_LABEL[c.documentType] : null,
      reason: c.reason,
      sentAt: c.sentAt,
      checkedAt: c.checkedAt,
    };
  }

  private link(path: string) {
    return `${this.config.get<string>('FRONTEND_URL') || 'http://localhost:3000'}${path}`;
  }

  private async tell(userId: string, subject: string, lines: string[], link: { url: string; label: string }) {
    try {
      const { email } = await this.userOrFail(userId);
      await this.mail.sendAgentNotice(email, subject, lines, link);
    } catch (err) {
      this.logger.error(`ID check email not sent to user ${userId}: ${(err as Error).message}`);
    }
  }
}
