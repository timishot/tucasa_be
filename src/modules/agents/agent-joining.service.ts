import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, IsNull, Raw, Repository } from 'typeorm';
import { limit } from '@/common/utils/limits';
import { Users } from '@database/entities';
import { Role } from '@/common/enums/role.enum';
import { Landlord } from '@entities/landlord/landlord.entity';
import { AgentKind, AgentProfile, AgentStatus, TUCASA_AGENT_COMMISSION_PCT } from '@entities/agent/agent-profile.entity';
import { AgentAssignment, AssignmentSource, AssignmentStatus } from '@entities/agent/agent-assignment.entity';
import { AgentCode } from '@entities/agent/agent-code.entity';
import { ApplyAgentDto, InviteAgentDto } from '@/common/dto/agent.dto';
import { DocumentsService } from '@/modules/minio/documents.service';
import { MailService } from '@/modules/mail/mail.service';
import { agentPortalUrl, assignmentView, landlordName, permissionsOrDefault, siteUrl } from './agent-words';
import { AgentNoticesService } from './agent-notices.service';
import { AgentsService } from './agents.service';

/** Emails to agents a landlord may send in a day, and how many one address may get from everyone. */
const INVITES_A_DAY = 20;
const INVITES_TO_ONE = 5;

/** Becoming an agent: a landlord's invite, or an application to TuCasa. */
@Injectable()
export class AgentJoiningService {
  private readonly logger = new Logger(AgentJoiningService.name);

  constructor(
    @InjectRepository(AgentProfile) private readonly agentRepo: Repository<AgentProfile>,
    @InjectRepository(AgentAssignment) private readonly assignmentRepo: Repository<AgentAssignment>,
    @InjectRepository(Landlord) private readonly landlordRepo: Repository<Landlord>,
    @InjectRepository(Users) private readonly userRepo: Repository<Users>,
    private readonly dataSource: DataSource,
    private readonly mail: MailService,
    private readonly documents: DocumentsService,
    private readonly agents: AgentsService,
    private readonly notices: AgentNoticesService,
  ) {}

  // ─── Invites from a landlord ───────────────────────────────

  /**
   * A landlord invites someone to be their own agent. The answer is the same
   * whether or not the email has an account: the invite waits with no agent,
   * whoever owns that email sees it, and only accepting links their account.
   */
  async inviteAgent(landlordUserId: string, dto: InviteAgentDto) {
    const landlord = await this.landlordRepo.findOne({
      where: { userId: landlordUserId },
      relations: ['user'],
    });
    if (!landlord) throw new NotFoundException('Landlord profile not found');

    const email = dto.email.trim().toLowerCase();
    await limit(this.dataSource, `agent-invites:${landlordUserId}`, INVITES_A_DAY, 'day', "You've invited a lot of agents today. Try again tomorrow.");
    await limit(this.dataSource, `agent-invites-to:${email}`, INVITES_TO_ONE, 'day', 'This person has had a few invites today. Try again tomorrow.');
    if (email === landlord.user?.email?.trim().toLowerCase()) throw new BadRequestException("You can't be your own agent");
    const theirs = { landlordId: landlord.id };
    if (await this.assignmentRepo.exists({ where: { ...theirs, status: AssignmentStatus.ACTIVE, agent: { user: { email: Raw((c) => `LOWER(${c}) = :email`, { email }) } } } }))
      throw new ConflictException('You have already added this agent');
    if (await this.assignmentRepo.exists({ where: { ...theirs, status: AssignmentStatus.PENDING, inviteEmail: email } })) throw new ConflictException('You have already invited this email');

    const saved = await this.assignmentRepo.save(
      this.assignmentRepo.create({
        landlordId: landlord.id,
        agentId: null,
        inviteEmail: email,
        propertyIds: dto.propertyIds?.length ? dto.propertyIds : null,
        commissionPct: dto.commissionPct,
        permissions: permissionsOrDefault(dto.permissions),
        checksListings: dto.checksListings ?? true,
        status: AssignmentStatus.PENDING,
        source: AssignmentSource.LANDLORD_INVITE,
        createdById: landlordUserId,
      }),
    );
    this.sendInviteEmail(landlord, saved, email);
    return this.agents.getAssignment(saved.id);
  }

  /** Best effort: the invite also shows on the invitee's invite page. */
  private sendInviteEmail(landlord: Landlord, a: AgentAssignment, to: string) {
    this.mail
      .sendAgentInviteEmail(
        to,
        landlordName(landlord),
        a.commissionPct,
        `${siteUrl()}/agent-invite?invite=${a.id}`,
      )
      .catch((err) =>
        this.logger.warn(`Agent invite email to ${to} failed: ${err?.message ?? err}`),
      );
  }

  /**
   * Invitations waiting for the signed-in person's answer: ones made to
   * their agent profile, and ones made to their email before they had one.
   */
  async listMyInvites(user: Users) {
    const email = user.email.trim().toLowerCase();
    const invites = await this.assignmentRepo.find({
      where: [
        { status: AssignmentStatus.PENDING, agent: { userId: user.id } },
        { status: AssignmentStatus.PENDING, agentId: IsNull(), inviteEmail: email },
      ],
      relations: ['agent', 'agent.user', 'landlord', 'landlord.user'],
      order: { createdAt: 'DESC' },
    });
    return invites.map((a) => assignmentView(a));
  }

  /** What the invite page shows before sign-in; the id is the secret. */
  async previewInvite(id: string) {
    const a = await this.assignmentRepo.findOne({
      where: { id, source: AssignmentSource.LANDLORD_INVITE },
      relations: ['agent', 'agent.user', 'landlord', 'landlord.user'],
    });
    if (!a) throw new NotFoundException('Invitation not found');
    // Not whether they have an account: the landlord can open this too.
    return {
      id: a.id,
      status: a.status,
      landlordName: landlordName(a.landlord),
      commissionPct: a.commissionPct,
      email: a.inviteEmail,
    };
  }

  private async findMyInviteOrFail(id: string, user: Users) {
    const a = await this.assignmentRepo.findOne({ where: { id }, relations: ['agent'] });
    const mine = a?.agentId
      ? a.agent?.userId === user.id
      : a?.inviteEmail === user.email.trim().toLowerCase();
    if (!a || !mine) throw new NotFoundException('Invitation not found');
    if (a.status !== AssignmentStatus.PENDING) {
      throw new ConflictException('This invitation has already been answered');
    }
    return a;
  }

  /** Accept: the assignment starts and the account becomes an agent. */
  async acceptInvite(id: string, user: Users) {
    const a = await this.findMyInviteOrFail(id, user);
    if (user.role === Role.ADMIN || user.role === Role.LANDLORD) {
      throw new BadRequestException(
        'Landlord and admin accounts cannot be agents. Use a separate account.',
      );
    }
    const profile = await this.agentRepo.findOne({ where: { userId: user.id } });
    if (profile && profile.kind === AgentKind.TUCASA) {
      throw new BadRequestException(
        "TuCasa agents can't also be a landlord's own agent.",
      );
    }
    if (profile?.status === AgentStatus.SUSPENDED) {
      throw new BadRequestException('Your agent account is suspended');
    }
    await this.dataSource.transaction(async (em) => {
      const agent =
        profile ??
        (await em.save(
          em.create(AgentProfile, {
            userId: user.id,
            kind: AgentKind.PERSONAL,
            status: AgentStatus.ACTIVE,
            defaultCommissionPct: a.commissionPct,
            phoneNumber: user.phoneNumber,
            createdById: a.createdById ?? undefined,
          }),
        ));
      await em.update(Users, { id: user.id }, { role: Role.AGENT });
      await em.update(
        AgentAssignment,
        { id: a.id },
        { status: AssignmentStatus.ACTIVE, agentId: agent.id },
      );
    });
    void this.notices.notifyInviteAnswered(id, user, true);
    return this.agents.getAssignment(id);
  }

  async declineInvite(id: string, user: Users) {
    const a = await this.findMyInviteOrFail(id, user);
    a.status = AssignmentStatus.ENDED;
    a.endedAt = new Date();
    await this.assignmentRepo.save(a);
    void this.notices.notifyInviteAnswered(id, user, false);
    return this.agents.getAssignment(id);
  }

  // ─── Applications ──────────────────────────────────────────

  /**
   * Someone chose "agent" during onboarding. Their account becomes an
   * agent account at once. TuCasa applicants wait for an admin unless they
   * have a code; a landlord's own agent is active straight away and works
   * once a landlord invites them.
   */
  async apply(user: Users, dto: ApplyAgentDto) {
    if (user.role === Role.ADMIN || user.role === Role.LANDLORD) {
      throw new BadRequestException(
        'Landlord and admin accounts cannot be agents. Use a separate account.',
      );
    }
    if (await this.landlordRepo.exist({ where: { userId: user.id } })) {
      throw new ConflictException('This account is a landlord');
    }

    const existing = await this.agentRepo.findOne({ where: { userId: user.id } });
    if (existing?.status === AgentStatus.SUSPENDED) {
      throw new BadRequestException('Your agent account is suspended');
    }
    if (existing && existing.kind !== dto.kind) {
      const busy = await this.assignmentRepo.exist({
        where: [
          { agentId: existing.id, status: AssignmentStatus.ACTIVE },
          { agentId: existing.id, status: AssignmentStatus.PENDING },
        ],
      });
      if (busy && existing.status !== AgentStatus.REJECTED) {
        throw new ConflictException(
          existing.kind === AgentKind.TUCASA
            ? 'You are already a TuCasa agent'
            : 'You already work as a landlord’s own agent',
        );
      }
    }
    if (
      existing &&
      existing.kind === dto.kind &&
      (existing.status === AgentStatus.ACTIVE || existing.status === AgentStatus.PENDING)
    ) {
      // Already set up; make sure the role matches and go on.
      await this.userRepo.update({ id: user.id }, { role: Role.AGENT });
      return this.agents.getMyAgentProfile(user.id);
    }

    if (dto.idDocumentUrl && !(await this.documents.theirs(dto.idDocumentUrl, user.id)))
      throw new BadRequestException({ code: 'DOCUMENT_GONE', message: "Your ID didn't upload properly. Choose it again." });
    const tucasa = dto.kind === AgentKind.TUCASA;
    await this.dataSource.transaction(async (em) => {
      let code: AgentCode | null = null;
      if (tucasa && dto.code?.trim()) {
        code = await em.findOne(AgentCode, {
          where: { code: dto.code.trim().toUpperCase() },
          lock: { mode: 'pessimistic_write' },
        });
        if (!code || code.offAt || code.uses >= code.maxUses || (code.expiresAt && code.expiresAt < new Date())) {
          throw new BadRequestException(
            'This code is not valid. Check it, or apply without one.',
          );
        }
        code.uses += 1;
        code.usedById = user.id;
        code.usedAt = new Date();
        await em.save(code);
      }

      const profile = existing ?? em.create(AgentProfile, { userId: user.id });
      Object.assign(profile, {
        kind: dto.kind,
        status: tucasa ? AgentStatus.PENDING : AgentStatus.ACTIVE,
        defaultCommissionPct: tucasa ? TUCASA_AGENT_COMMISSION_PCT : profile.defaultCommissionPct ?? 0,
        phoneNumber: dto.phoneNumber ?? profile.phoneNumber ?? user.phoneNumber,
        areas: dto.areas ?? code?.areas ?? profile.areas,
        codeId: code?.id ?? null,
        // Applying again starts again: a new meeting, and a new look at the ID.
        meetAt: null, meetPlace: null, meetById: null, metAt: null, metById: null, metNote: null, idCheckedAt: null, idCheckedById: null,
        bio: dto.bio ?? profile.bio,
        experience: dto.experience ?? profile.experience ?? null,
        // Not loaded with the profile (select: false), so only set it when a new one is sent.
        ...(dto.idDocumentUrl ? { idDocumentUrl: dto.idDocumentUrl } : {}),
        reviewedById: null,
        rejectionReason: null,
        createdById: profile.createdById ?? user.id,
      });
      await em.save(profile);
      await em.update(Users, { id: user.id }, { role: Role.AGENT });
    });
    return this.agents.getMyAgentProfile(user.id);
  }

  private async findPendingApplicationOrFail(id: string) {
    const agent = await this.agents.findAgentOrFail(id);
    if (agent.status !== AgentStatus.PENDING) {
      throw new ConflictException('This application has already been answered');
    }
    return agent;
  }

  async approveApplication(id: string, adminId: string) {
    const agent = await this.findPendingApplicationOrFail(id);
    agent.status = AgentStatus.ACTIVE;
    agent.reviewedById = adminId;
    await this.agentRepo.save(agent);
    this.mail
      .sendAgentApplicationResultEmail(agent.user.email, true, agentPortalUrl())
      .catch((err) => this.logger.warn(`Approval email failed: ${err?.message ?? err}`));
    return this.agents.getAgent(id);
  }

  /** Reject: the account goes back to being a tenant. */
  async rejectApplication(id: string, adminId: string, reason?: string) {
    const agent = await this.findPendingApplicationOrFail(id);
    await this.dataSource.transaction(async (em) => {
      await em.update(
        AgentProfile,
        { id },
        { status: AgentStatus.REJECTED, reviewedById: adminId, rejectionReason: reason ?? null },
      );
      await em.update(Users, { id: agent.userId }, { role: Role.TENANT });
    });
    this.mail
      .sendAgentApplicationResultEmail(agent.user.email, false, siteUrl(), reason)
      .catch((err) => this.logger.warn(`Rejection email failed: ${err?.message ?? err}`));
    return this.agents.getAgent(id);
  }
}
