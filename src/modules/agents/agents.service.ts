// modules/agents/agents.service.ts
import { Payout, PayoutStatus } from '@entities/payments';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, MoreThan, Repository } from 'typeorm';
import { Users } from '@database/entities';
import { Role } from '@/common/enums/role.enum';
import { Landlord } from '@entities/landlord/landlord.entity';
import {
  AgentKind,
  AgentProfile,
  AgentStatus,
  TUCASA_AGENT_COMMISSION_PCT,
} from '@entities/agent/agent-profile.entity';
import {
  AgentAssignment,
  AgentPermissions,
  AssignmentSource,
  AssignmentStatus,
  DEFAULT_AGENT_PERMISSIONS,
} from '@entities/agent/agent-assignment.entity';
import {
  AgentRequest,
  AgentRequestStatus,
} from '@entities/agent/agent-request.entity';
import { AgentCode } from '@entities/agent/agent-code.entity';
import { AgentChecks, Property, PropertyStatus } from '@entities/property/property.entity';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import {
  AllocationStatus,
  AllocationType,
  LedgerAccountCode,
  LedgerEntry,
  LedgerEntryType,
  Payment,
  PaymentAllocation,
  PaymentStatus,
} from '@entities/payments';
import {
  AgentListQueryDto,
  ApplyAgentDto,
  AssignmentListQueryDto,
  MarkCommissionPaidDto,
  CreateAgentRequestDto,
  CreateAssignmentDto,
  CreateTucasaAgentDto,
  InviteAgentDto,
  UpdateAgentDto,
  UpdateAssignmentDto,
} from '@/common/dto/agent.dto';
import { DocumentsService } from '@/modules/minio/documents.service';
import { MailService } from '@/modules/mail/mail.service';
import { longDay } from '@/modules/agreements/agreement-text';
import { theHome, whenInLagos } from '@/modules/notifications/notification-words';
import { Viewing, ViewingStatus } from '@entities/viewing/viewing.entity';
import { shareStage } from '@/common/utils/working-days';
import { bankProblem } from '@/modules/payouts/bank-problem';
import { accountWaitsUntil } from '@/modules/payouts/payout-holds';
import { inspectionEarnings } from '@/modules/payouts/inspection-earnings';
import { takenDownHomes } from '@/modules/viewings/taken-down';
import { agentCutAt, type Accepted } from './agent-cut';
import { getAllowedOrigins } from '@/config/origins.config';

/** User fields safe to show other parties (no auth or ban details). */
export type PublicUser = Pick<
  Users,
  'id' | 'email' | 'firstName' | 'lastName' | 'name' | 'image' | 'phoneNumber'
>;

const toPublicUser = (user?: Users | null): PublicUser | null =>
  user
    ? {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        name: user.name,
        image: user.image,
        phoneNumber: user.phoneNumber,
      }
    : null;

const lower = (s: string) => `${s.charAt(0).toLowerCase()}${s.slice(1)}`;

@Injectable()
export class AgentsService {
  private readonly logger = new Logger(AgentsService.name);

  constructor(
    @InjectRepository(AgentProfile)
    private readonly agentRepo: Repository<AgentProfile>,
    @InjectRepository(AgentAssignment)
    private readonly assignmentRepo: Repository<AgentAssignment>,
    @InjectRepository(AgentRequest)
    private readonly requestRepo: Repository<AgentRequest>,
    @InjectRepository(Landlord)
    private readonly landlordRepo: Repository<Landlord>,
    @InjectRepository(Users)
    private readonly userRepo: Repository<Users>,
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
    @InjectRepository(Booking)
    private readonly bookingRepo: Repository<Booking>,
    @InjectRepository(PaymentAllocation)
    private readonly allocationRepo: Repository<PaymentAllocation>,
    private readonly dataSource: DataSource,
    private readonly mail: MailService,
    private readonly documents: DocumentsService,
  ) {}

  // ─── Views ─────────────────────────────────────────────────

  private agentView(agent: AgentProfile, activeAssignments?: number) {
    const { user, assignments, ...rest } = agent;
    return {
      ...rest,
      user: toPublicUser(user),
      ...(activeAssignments !== undefined && { activeAssignments }),
      ...(assignments && {
        assignments: assignments.map((a) => this.assignmentView(a)),
      }),
    };
  }

  private assignmentView(a: AgentAssignment) {
    const { agent, landlord, ...rest } = a;
    return {
      ...rest,
      agent: agent
        ? { id: agent.id, kind: agent.kind, status: agent.status, user: toPublicUser(agent.user) }
        : undefined,
      landlord: landlord
        ? { id: landlord.id, type: landlord.type, user: toPublicUser(landlord.user) }
        : undefined,
    };
  }

  private requestView(r: AgentRequest) {
    const { landlord, ...rest } = r;
    return {
      ...rest,
      landlord: landlord
        ? { id: landlord.id, type: landlord.type, country: landlord.country, user: toPublicUser(landlord.user) }
        : undefined,
    };
  }

  // ─── Agents ────────────────────────────────────────────────

  async listAgents(query: AgentListQueryDto) {
    const qb = this.agentRepo
      .createQueryBuilder('agent')
      .leftJoinAndSelect('agent.user', 'user')
      .loadRelationCountAndMap(
        'agent.activeAssignments',
        'agent.assignments',
        'active',
        (sub) => sub.where('active.status = :s', { s: AssignmentStatus.ACTIVE }),
      )
      .orderBy('agent.createdAt', 'DESC');
    if (query.kind) qb.andWhere('agent.kind = :kind', { kind: query.kind });
    if (query.status) qb.andWhere('agent.status = :status', { status: query.status });

    const agents = await qb.getMany();
    return agents.map((a) =>
      this.agentView(a, (a as AgentProfile & { activeAssignments: number }).activeAssignments),
    );
  }

  private async findAgentOrFail(id: string): Promise<AgentProfile> {
    const agent = await this.agentRepo.findOne({ where: { id }, relations: ['user'] });
    if (!agent) throw new NotFoundException('Agent not found');
    return agent;
  }

  async getAgent(id: string) {
    const agent = await this.agentRepo.findOne({
      where: { id },
      relations: ['user', 'assignments', 'assignments.landlord', 'assignments.landlord.user'],
      order: { assignments: { createdAt: 'DESC' } },
    });
    if (!agent) throw new NotFoundException('Agent not found');
    return this.agentView(agent);
  }

  async getMyAgentProfile(userId: string) {
    const agent = await this.agentRepo.findOne({
      where: { userId },
      relations: ['user', 'assignments', 'assignments.landlord', 'assignments.landlord.user'],
      order: { assignments: { createdAt: 'DESC' } },
    });
    if (!agent) throw new NotFoundException('Agent profile not found');
    return this.agentView(agent);
  }

  /**
   * Make an existing account a TuCasa caretaker: sets user.role to agent
   * and creates the profile. Admins and landlords can't be made agents
   * (a landlord must remove their landlord profile first).
   */
  async createTucasaAgent(dto: CreateTucasaAgentDto, adminId: string) {
    const email = dto.email.trim().toLowerCase();
    const user = await this.userRepo
      .createQueryBuilder('u')
      .where('LOWER(u.email) = :email', { email })
      .getOne();
    if (!user) {
      throw new NotFoundException(
        'No account uses this email. Ask the person to sign up first.',
      );
    }
    if (user.role === Role.ADMIN) {
      throw new BadRequestException('Admins cannot be agents');
    }
    if (await this.landlordRepo.exist({ where: { userId: user.id } })) {
      throw new ConflictException('This account is a landlord');
    }
    if (await this.agentRepo.exist({ where: { userId: user.id } })) {
      throw new ConflictException('This account is already an agent');
    }

    const saved = await this.dataSource.transaction(async (em) => {
      await em.update(Users, { id: user.id }, { role: Role.AGENT });
      return em.save(
        em.create(AgentProfile, {
          userId: user.id,
          kind: AgentKind.TUCASA,
          status: AgentStatus.ACTIVE,
          defaultCommissionPct: TUCASA_AGENT_COMMISSION_PCT,
          phoneNumber: dto.phoneNumber ?? user.phoneNumber,
          areas: dto.areas,
          bio: dto.bio,
          createdById: adminId,
        }),
      );
    });
    saved.user = { ...user, role: Role.AGENT };
    return this.agentView(saved, 0);
  }

  async updateAgent(id: string, dto: UpdateAgentDto) {
    const agent = await this.findAgentOrFail(id);
    Object.assign(agent, {
      ...(dto.status !== undefined && { status: dto.status }),
      ...(dto.phoneNumber !== undefined && { phoneNumber: dto.phoneNumber }),
      ...(dto.areas !== undefined && { areas: dto.areas }),
      ...(dto.bio !== undefined && { bio: dto.bio }),
    });
    return this.agentView(await this.agentRepo.save(agent));
  }

  // ─── Assignments ───────────────────────────────────────────

  async listAssignments(query: AssignmentListQueryDto) {
    const assignments = await this.assignmentRepo.find({
      where: {
        ...(query.landlordId && { landlordId: query.landlordId }),
        ...(query.agentId && { agentId: query.agentId }),
        ...(query.status && { status: query.status }),
      },
      relations: ['agent', 'agent.user', 'landlord', 'landlord.user'],
      order: { createdAt: 'DESC' },
    });
    return assignments.map((a) => this.assignmentView(a));
  }

  /** The signed-in landlord's agents (current and past). */
  async listMyLandlordAssignments(userId: string) {
    const landlord = await this.findLandlordByUserOrFail(userId);
    const list = await this.listAssignments({ landlordId: landlord.id });
    const ids = list.map((a) => a.id);
    const now = new Date();
    const [earned, thisYear, asked] = await Promise.all([
      this.earnedByAssignment(ids),
      this.earnedByAssignment(ids, new Date(now.getFullYear(), 0, 1)),
      this.requestsPerHome(landlord.id, new Date(now.getFullYear(), now.getMonth(), 1)),
    ]);
    return list.map((a) => ({
      ...a,
      // What each agent has earned from this landlord's rent, in all and this year.
      earnedKobo: earned.get(a.id) ?? 0,
      earnedThisYearKobo: thisYear.get(a.id) ?? 0,
      requestsThisMonth:
        a.status === AssignmentStatus.ACTIVE
          ? [...asked].reduce((n, [home, count]) => (a.propertyIds && !a.propertyIds.includes(home) ? n : n + count), 0)
          : 0,
    }));
  }

  /** Admin: put a TuCasa caretaker on a landlord. Commission is fixed. */
  async assignTucasaAgent(
    dto: CreateAssignmentDto,
    adminId: string,
    source = AssignmentSource.ADMIN,
    requestId: string | null = null,
  ) {
    const landlord = await this.landlordRepo.findOne({ where: { id: dto.landlordId } });
    if (!landlord) throw new NotFoundException('Landlord not found');

    const agent = await this.findAgentOrFail(dto.agentId);
    if (agent.kind !== AgentKind.TUCASA) {
      throw new BadRequestException('Only TuCasa agents can be assigned by an admin');
    }
    if (agent.status !== AgentStatus.ACTIVE) {
      throw new BadRequestException('This agent is not active');
    }

    const existing = await this.assignmentRepo.findOne({
      where: { landlordId: landlord.id, agentId: agent.id, status: AssignmentStatus.ACTIVE },
    });
    if (existing) throw new ConflictException('This agent already works for this landlord');

    const saved = await this.assignmentRepo.save(
      this.assignmentRepo.create({
        landlordId: landlord.id,
        agentId: agent.id,
        propertyIds: dto.propertyIds?.length ? dto.propertyIds : null,
        commissionPct: TUCASA_AGENT_COMMISSION_PCT,
        permissions: this.permissionsOrDefault(dto.permissions),
        status: AssignmentStatus.ACTIVE,
        source,
        requestId,
        createdById: adminId,
      }),
    );
    void this.notifyAssigned(saved.id);
    return this.getAssignment(saved.id);
  }

  private permissionsOrDefault(p?: Partial<AgentPermissions>): AgentPermissions {
    return { ...DEFAULT_AGENT_PERMISSIONS, ...(p ?? {}) };
  }

  async getAssignment(id: string) {
    const a = await this.assignmentRepo.findOne({
      where: { id },
      relations: ['agent', 'agent.user', 'landlord', 'landlord.user'],
    });
    if (!a) throw new NotFoundException('Assignment not found');
    return this.assignmentView(a);
  }

  /** End an assignment. Admins may end any; a landlord only their own. */
  async endAssignment(id: string, user: Users) {
    const a = await this.assignmentRepo.findOne({ where: { id }, relations: ['landlord'] });
    if (!a) throw new NotFoundException('Assignment not found');
    if (user.role !== Role.ADMIN && a.landlord?.userId !== user.id) {
      throw new ForbiddenException('You cannot change this assignment');
    }
    if (a.status === AssignmentStatus.ENDED) return this.getAssignment(id);
    const wasActive = a.status === AssignmentStatus.ACTIVE;
    a.status = AssignmentStatus.ENDED;
    a.endedAt = new Date();
    await this.assignmentRepo.save(a);
    if (wasActive) {
      await this.handBackDrafts(a);
      await this.moveVisits(a);
      void this.notifyEnded(id);
    }
    return this.getAssignment(id);
  }

  // ─── Requests ──────────────────────────────────────────────

  private async findLandlordByUserOrFail(userId: string): Promise<Landlord> {
    const landlord = await this.landlordRepo.findOne({ where: { userId } });
    if (!landlord) throw new NotFoundException('Landlord profile not found');
    return landlord;
  }

  async createRequest(userId: string, dto: CreateAgentRequestDto) {
    const landlord = await this.findLandlordByUserOrFail(userId);
    const open = await this.requestRepo.exist({
      where: { landlordId: landlord.id, status: AgentRequestStatus.OPEN },
    });
    if (open) throw new ConflictException('You already have an open request');

    const homes = dto.propertyIds?.length
      ? await this.propertyRepo.find({ where: { id: In(dto.propertyIds), landlordId: landlord.id, removedAt: IsNull() }, select: { id: true, lga: true, state: true } })
      : [];
    if (dto.propertyIds?.length && homes.length !== new Set(dto.propertyIds).size) throw new BadRequestException('Pick homes from your own list');
    const saved = await this.requestRepo.save(
      this.requestRepo.create({
        landlordId: landlord.id,
        note: dto.note ?? null,
        areas: dto.areas ?? ([...new Set(homes.map((h) => [h.lga, h.state].filter(Boolean).join(', ')).filter(Boolean))].join('; ').slice(0, 200) || null),
        propertyIds: homes.length ? homes.map((h) => h.id) : null,
        forNewHomes: !!dto.forNewHomes && homes.length > 0,
        status: AgentRequestStatus.OPEN,
      }),
    );
    return this.requestView(saved);
  }

  async listMyRequests(userId: string) {
    const landlord = await this.findLandlordByUserOrFail(userId);
    const requests = await this.requestRepo.find({
      where: { landlordId: landlord.id },
      order: { createdAt: 'DESC' },
    });
    return requests.map((r) => this.requestView(r));
  }

  async listRequests(status?: AgentRequestStatus) {
    const requests = await this.requestRepo.find({
      where: status ? { status } : {},
      relations: ['landlord', 'landlord.user'],
      order: { createdAt: 'DESC' },
    });
    return requests.map((r) => this.requestView(r));
  }

  private async findOpenRequestOrFail(id: string): Promise<AgentRequest> {
    const request = await this.requestRepo.findOne({ where: { id } });
    if (!request) throw new NotFoundException('Request not found');
    if (request.status !== AgentRequestStatus.OPEN) {
      throw new ConflictException('This request has already been answered');
    }
    return request;
  }

  async assignRequest(
    id: string,
    agentId: string,
    adminId: string,
    permissions?: Partial<AgentPermissions>,
  ) {
    const request = await this.findOpenRequestOrFail(id);
    const before = request.propertyIds
      ? await this.assignmentRepo.findOne({ where: { landlordId: request.landlordId, agentId, status: AssignmentStatus.ACTIVE } })
      : null;
    // Someone already looking after other homes of theirs takes these on too.
    const assignment = before
      ? await this.addHomes(before, request.propertyIds!)
      : await this.assignTucasaAgent(
          { landlordId: request.landlordId, agentId, propertyIds: request.propertyIds ?? undefined, permissions: permissions as AgentPermissions },
          adminId,
          AssignmentSource.LANDLORD_REQUEST,
          request.id,
        );
    if (request.forNewHomes && request.propertyIds) {
      const homes = await this.propertyRepo.find({ where: { id: In(request.propertyIds) }, select: { id: true, lga: true } });
      const areas = [...new Set([...(before?.areas ?? []), ...homes.map((h) => h.lga).filter(Boolean)])];
      await this.assignmentRepo.update(assignment.id, { areas });
    }
    request.status = AgentRequestStatus.ASSIGNED;
    request.assignmentId = assignment.id;
    request.handledById = adminId;
    await this.requestRepo.save(request);
    return { request: this.requestView(request), assignment };
  }

  private async addHomes(a: AgentAssignment, homes: string[]) {
    if (a.propertyIds) await this.assignmentRepo.update(a.id, { propertyIds: [...new Set([...a.propertyIds, ...homes])] });
    void this.notifyAssigned(a.id);
    return this.getAssignment(a.id);
  }

  async declineRequest(id: string, adminId: string, reason?: string) {
    const request = await this.findOpenRequestOrFail(id);
    request.status = AgentRequestStatus.DECLINED;
    request.declineReason = reason ?? null;
    request.handledById = adminId;
    const saved = await this.requestRepo.save(request);
    void this.notifyRequestDeclined(saved);
    return this.requestView(saved);
  }

  async cancelMyRequest(id: string, userId: string) {
    const landlord = await this.findLandlordByUserOrFail(userId);
    const request = await this.findOpenRequestOrFail(id);
    if (request.landlordId !== landlord.id) {
      throw new ForbiddenException('You cannot change this request');
    }
    request.status = AgentRequestStatus.CANCELLED;
    return this.requestView(await this.requestRepo.save(request));
  }

  // ─── Personal agents (landlord invites) ────────────────────

  /**
   * A landlord invites someone to be their own agent. The person must
   * already have a TuCasa account; the assignment stays pending until
   * they accept, and only then does their account become an agent.
   */
  async inviteAgent(landlordUserId: string, dto: InviteAgentDto) {
    const landlord = await this.landlordRepo.findOne({
      where: { userId: landlordUserId },
      relations: ['user'],
    });
    if (!landlord) throw new NotFoundException('Landlord profile not found');

    const email = dto.email.trim().toLowerCase();
    const user = await this.userRepo
      .createQueryBuilder('u')
      .where('LOWER(u.email) = :email', { email })
      .getOne();
    if (!user) return this.inviteByEmailOnly(landlord, landlordUserId, email, dto);
    if (user.id === landlordUserId) {
      throw new BadRequestException("You can't be your own agent");
    }
    if (user.role === Role.ADMIN) {
      throw new BadRequestException('This account cannot be an agent');
    }
    if (await this.landlordRepo.exist({ where: { userId: user.id } })) {
      throw new ConflictException('This account belongs to a landlord');
    }

    let agent = await this.agentRepo.findOne({ where: { userId: user.id } });
    if (agent?.kind === AgentKind.TUCASA) {
      throw new BadRequestException(
        'This person is a TuCasa caretaker. Ask TuCasa for a caretaker instead.',
      );
    }
    if (agent?.status === AgentStatus.SUSPENDED) {
      throw new BadRequestException('This agent is suspended');
    }
    if (agent) {
      const existing = await this.assignmentRepo.findOne({
        where: [
          { landlordId: landlord.id, agentId: agent.id, status: AssignmentStatus.ACTIVE },
          { landlordId: landlord.id, agentId: agent.id, status: AssignmentStatus.PENDING },
        ],
      });
      if (existing) throw new ConflictException('You have already added this agent');
    } else {
      // The profile exists from the invite on; the role changes on accept.
      agent = await this.agentRepo.save(
        this.agentRepo.create({
          userId: user.id,
          kind: AgentKind.PERSONAL,
          status: AgentStatus.ACTIVE,
          defaultCommissionPct: dto.commissionPct,
          phoneNumber: user.phoneNumber,
          createdById: landlordUserId,
        }),
      );
    }

    const saved = await this.assignmentRepo.save(
      this.assignmentRepo.create({
        landlordId: landlord.id,
        agentId: agent.id,
        propertyIds: dto.propertyIds?.length ? dto.propertyIds : null,
        commissionPct: dto.commissionPct,
        permissions: this.permissionsOrDefault(dto.permissions),
        checksListings: dto.checksListings ?? true,
        status: AssignmentStatus.PENDING,
        source: AssignmentSource.LANDLORD_INVITE,
        inviteEmail: email,
        createdById: landlordUserId,
      }),
    );
    this.sendInviteEmail(landlord, saved, user.email);
    return this.getAssignment(saved.id);
  }

  /**
   * Invite an email with no account yet. The invite waits with no agent;
   * whoever signs up with that email sees it and can accept it.
   */
  private async inviteByEmailOnly(
    landlord: Landlord,
    landlordUserId: string,
    email: string,
    dto: InviteAgentDto,
  ) {
    const existing = await this.assignmentRepo.findOne({
      where: {
        landlordId: landlord.id,
        inviteEmail: email,
        agentId: IsNull(),
        status: AssignmentStatus.PENDING,
      },
    });
    if (existing) throw new ConflictException('You have already invited this email');

    const saved = await this.assignmentRepo.save(
      this.assignmentRepo.create({
        landlordId: landlord.id,
        agentId: null,
        inviteEmail: email,
        propertyIds: dto.propertyIds?.length ? dto.propertyIds : null,
        commissionPct: dto.commissionPct,
        permissions: this.permissionsOrDefault(dto.permissions),
        checksListings: dto.checksListings ?? true,
        status: AssignmentStatus.PENDING,
        source: AssignmentSource.LANDLORD_INVITE,
        createdById: landlordUserId,
      }),
    );
    this.sendInviteEmail(landlord, saved, email);
    return this.getAssignment(saved.id);
  }

  private landlordName(landlord: Landlord) {
    return (
      [landlord.user?.firstName, landlord.user?.lastName].filter(Boolean).join(' ') ||
      landlord.user?.name ||
      'A landlord'
    );
  }

  private siteUrl() {
    return process.env.FRONTEND_URL ?? getAllowedOrigins()[0];
  }

  private agentPortalUrl() {
    const url = new URL(this.siteUrl());
    url.host = `agent.${url.host}`;
    return url.origin;
  }

  /** Best effort: the invite also shows on the invitee's invite page. */
  private sendInviteEmail(landlord: Landlord, a: AgentAssignment, to: string) {
    this.mail
      .sendAgentInviteEmail(
        to,
        this.landlordName(landlord),
        a.commissionPct,
        `${this.siteUrl()}/agent-invite?invite=${a.id}`,
      )
      .catch((err) =>
        this.logger.warn(`Agent invite email to ${to} failed: ${err?.message ?? err}`),
      );
  }

  /** Landlord changes an agent's permissions, properties or (personal) share. */
  async updateMyAssignment(id: string, landlordUserId: string, dto: UpdateAssignmentDto) {
    const a = await this.assignmentRepo.findOne({
      where: { id },
      relations: ['landlord', 'agent'],
    });
    if (!a) throw new NotFoundException('Assignment not found');
    if (a.landlord?.userId !== landlordUserId) {
      throw new ForbiddenException('You cannot change this assignment');
    }
    if (a.status === AssignmentStatus.ENDED) {
      throw new BadRequestException('This agent no longer works for you');
    }
    const before = { listings: !!a.permissions?.listings, checks: a.checksListings, pct: a.commissionPct };
    if (dto.commissionPct !== undefined) {
      if (a.agent?.kind === AgentKind.TUCASA && dto.commissionPct !== a.commissionPct) {
        throw new BadRequestException('TuCasa caretakers always earn 10%');
      }
      a.commissionPct = dto.commissionPct;
    }
    if (dto.permissions) a.permissions = this.permissionsOrDefault(dto.permissions);
    if (dto.checksListings !== undefined) a.checksListings = dto.checksListings;
    if (dto.propertyIds !== undefined) {
      a.propertyIds = dto.propertyIds.length ? dto.propertyIds : null;
    }
    if (a.permissions.listings) a.listingAskedAt = null;
    await this.assignmentRepo.save(a);
    if (a.status === AssignmentStatus.ACTIVE) {
      if (before.pct !== a.commissionPct) void this.notifyShareChanged(id, before.pct);
      const could = before.listings;
      const can = a.permissions.listings;
      if (could && !can) await this.handBackDrafts(a);
      await this.moveVisits(a);
      if (could !== can || (can && before.checks !== a.checksListings)) void this.notifyListingChanged(id);
    }
    return this.getAssignment(id);
  }

  /** The agent stops listing: what they hadn't sent becomes the landlord's own draft. Homes with the landlord or TuCasa stay where they are. */
  private async handBackDrafts(a: AgentAssignment) {
    const agent = a.agentId ? await this.agentRepo.findOne({ where: { id: a.agentId }, select: { id: true, userId: true } }) : null;
    if (!agent) return;
    await this.propertyRepo.update(
      { listedById: agent.userId, landlordId: a.landlordId, status: PropertyStatus.DRAFT, forLandlordSince: IsNull(), removedAt: IsNull() },
      { listedById: null, sentBackAt: null, sentBackAbout: null, sentBackNote: null },
    );
  }

  /** Inspections still to come at homes this agent no longer shows go to whoever shows them now, and so do the fees. */
  private async moveVisits(a: AgentAssignment) {
    const agent = a.agentId ? await this.agentRepo.findOne({ where: { id: a.agentId }, select: { id: true, userId: true } }) : null;
    if (!agent) return;
    const visits = this.dataSource.getRepository(Viewing);
    const open = { hostUserId: agent.userId, property: { landlordId: a.landlordId }, status: In([ViewingStatus.AWAITING_PAYMENT, ViewingStatus.REQUESTED, ViewingStatus.CONFIRMED]) };
    const now = new Date();
    const rows = await visits.find({ where: [{ ...open, startsAt: MoreThan(now) }, { ...open, suggestedStartsAt: MoreThan(now) }], relations: ['property', 'property.landlord', 'property.landlord.user', 'tenant'], order: { startsAt: 'ASC' } });
    const moved = new Map<string, { email?: string; name: string; link: { url: string; label: string }; rows: Viewing[] }>();
    for (const propertyId of new Set(rows.map((v) => v.propertyId))) {
      const here = rows.filter((v) => v.propertyId === propertyId);
      const next = await this.agentLookingAfter(propertyId);
      const landlord = here[0].property.landlord;
      const hostUserId = next?.userId ?? landlord.userId;
      if (hostUserId === agent.userId) continue;
      await visits.update({ id: In(here.map((v) => v.id)), hostUserId: agent.userId, status: open.status }, { hostUserId });
      const to = moved.get(hostUserId) ?? {
        email: next?.email ?? landlord.user?.email,
        name: next?.name ?? this.landlordName(landlord),
        link: next ? { url: `${this.agentPortalUrl()}/viewings`, label: 'See your inspections' } : { url: `${this.siteUrl()}/landlord/calendar`, label: 'See your calendar' },
        rows: [],
      };
      // Someone still paying hasn't booked yet.
      to.rows.push(...here.filter((v) => v.status !== ViewingStatus.AWAITING_PAYMENT));
      moved.set(hostUserId, to);
    }
    for (const to of moved.values()) {
      if (!to.rows.length) continue;
      const one = to.rows.length === 1;
      this.notify(to.email, one ? 'You have a new inspection to show' : `You have ${to.rows.length} new inspections to show`, [
        `The agent who was going to show ${one ? 'it' : 'them'} no longer looks after ${one ? 'this home' : 'these homes'}, so ${one ? 'it is' : 'they are'} yours now, with the inspection ${one ? 'fee' : 'fees'}.`,
        ...to.rows.map((v) => `${theHome(v.property)}, ${whenInLagos(v.startsAt)}${v.status === ViewingStatus.REQUESTED ? '. Not confirmed yet' : ''}.`),
      ], to.link);
      for (const v of to.rows)
        this.notify(v.tenant?.email, 'Someone else will show you the home', [`${to.name} now shows you ${theHome(v.property)}. The time, ${whenInLagos(v.startsAt)}, and your code stay the same.`], { url: `${this.siteUrl()}/tenant/booking`, label: 'See your bookings' });
    }
  }

  private async notifyShareChanged(assignmentId: string, was: number) {
    const a = await this.loadAssignment(assignmentId);
    if (!a?.agent) return;
    this.notify(
      a.agent.user?.email,
      `Your share with ${this.landlordName(a.landlord)} has changed`,
      [`It was ${was}% of the rent and is now ${a.commissionPct}%. Requests you already accepted keep the share they had.`],
      { url: `${this.agentPortalUrl()}/properties`, label: 'See your homes' },
    );
  }

  /** The landlord changed whether their agent lists homes, or who checks them first. */
  private async notifyListingChanged(assignmentId: string) {
    const a = await this.loadAssignment(assignmentId);
    if (!a?.agent) return;
    const name = this.landlordName(a.landlord);
    const [subject, line] = !a.permissions.listings
      ? [`You can no longer list homes for ${name}`, 'Drafts you started moved to them. You can still do the rest of your work for them.']
      : a.checksListings
        ? [`You can list homes for ${name}`, 'New homes you list go to them before TuCasa. Homes already with TuCasa stay there.']
        : [`You can send homes for ${name} straight to TuCasa`, 'They are told each time you send one, and can pull it back until TuCasa decides.'];
    this.notify(a.agent.user?.email, subject, [line], { url: `${this.agentPortalUrl()}/properties`, label: 'See your homes' });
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
    return invites.map((a) => this.assignmentView(a));
  }

  /** What the invite page shows before sign-in; the id is the secret. */
  async previewInvite(id: string) {
    const a = await this.assignmentRepo.findOne({
      where: { id, source: AssignmentSource.LANDLORD_INVITE },
      relations: ['agent', 'agent.user', 'landlord', 'landlord.user'],
    });
    if (!a) throw new NotFoundException('Invitation not found');
    const email = a.agent?.user?.email ?? a.inviteEmail;
    const hasAccount =
      !!a.agentId ||
      (!!email &&
        (await this.userRepo
          .createQueryBuilder('u')
          .where('LOWER(u.email) = :email', { email: email.toLowerCase() })
          .getExists()));
    return {
      id: a.id,
      status: a.status,
      landlordName: this.landlordName(a.landlord),
      commissionPct: a.commissionPct,
      email,
      hasAccount,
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
    void this.notifyInviteAnswered(id, user, true);
    return this.getAssignment(id);
  }

  async declineInvite(id: string, user: Users) {
    const a = await this.findMyInviteOrFail(id, user);
    a.status = AssignmentStatus.ENDED;
    a.endedAt = new Date();
    await this.assignmentRepo.save(a);
    void this.notifyInviteAnswered(id, user, false);
    return this.getAssignment(id);
  }

  // ─── Applications (onboarding) ─────────────────────────────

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
      return this.getMyAgentProfile(user.id);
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
    return this.getMyAgentProfile(user.id);
  }

  private async findPendingApplicationOrFail(id: string) {
    const agent = await this.findAgentOrFail(id);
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
      .sendAgentApplicationResultEmail(agent.user.email, true, this.agentPortalUrl())
      .catch((err) => this.logger.warn(`Approval email failed: ${err?.message ?? err}`));
    return this.getAgent(id);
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
      .sendAgentApplicationResultEmail(agent.user.email, false, this.siteUrl(), reason)
      .catch((err) => this.logger.warn(`Rejection email failed: ${err?.message ?? err}`));
    return this.getAgent(id);
  }

  // ─── Agent portal: what the agent looks after ──────────────

  /** The signed-in agent's live assignments (agent active, assignment active). */
  private async activeAssignments(userId: string) {
    return this.assignmentRepo.find({
      where: {
        status: AssignmentStatus.ACTIVE,
        agent: { userId, status: AgentStatus.ACTIVE },
      },
      relations: ['agent', 'landlord', 'landlord.user'],
    });
  }

  /** Properties an assignment covers: all the landlord's, or the chosen ones. */
  private async propertiesFor(assignments: AgentAssignment[]) {
    const out: { property: Property; assignment: AgentAssignment }[] = [];
    for (const a of assignments) {
      const properties = await this.propertyRepo.find({
        where: {
          landlordId: a.landlordId,
          removedAt: IsNull(),
          ...(a.propertyIds?.length && { id: In(a.propertyIds) }),
        },
        relations: ['media', 'rentalConditions', 'rentalConditions.customFees'],
        order: { createdAt: 'DESC' },
      });
      // A landlord's own unfinished homes are nobody else's business.
      for (const property of properties) if (property.status !== PropertyStatus.DRAFT || property.listedById === a.agent?.userId) out.push({ property, assignment: a });
    }
    return out;
  }

  private propertyCard(p: Property) {
    return {
      id: p.id,
      status: p.status,
      propertyType: p.propertyType,
      title: p.title, listingType: p.listingType,
      street: p.street,
      address: p.address,
      lga: p.lga,
      state: p.state,
      price: Number(p.price),
      currency: p.currency,
      period: p.period,
      image: p.media?.imageUrls?.[0] ?? null,
      verifiedAt: p.verifiedAt,
      changesAsked: p.changesAsked,
      changesAskedAt: p.changesAskedAt,
      turnedDownFor: p.turnedDownFor,
      sentAt: p.sentAt,
      listedById: p.listedById,
      forLandlordSince: p.forLandlordSince,
      forIdCheckSince: p.forIdCheckSince,
      sentBackAt: p.sentBackAt,
      sentBackAbout: p.sentBackAbout,
      sentBackNote: p.sentBackNote,
      landlordNudges: p.landlordNudges,
      changeWaiting: !!p.agentChange,
      rentalConditions: p.rentalConditions ?? null,
    };
  }

  private scopeView(a: AgentAssignment) {
    return {
      assignmentId: a.id,
      landlord: {
        id: a.landlordId,
        userId: a.landlord?.userId ?? null,
        name: this.landlordName(a.landlord),
        image: a.landlord?.user?.image ?? null,
      },
      commissionPct: a.commissionPct,
      permissions: a.permissions,
      checksListings: a.checksListings,
      listingAskedAt: a.listingAskedAt,
    };
  }

  /**
   * The agent only earns on bookings they accepted themselves: a place
   * rented before they joined, or accepted by the landlord, pays them nothing.
   */
  private acceptedBy(b: Booking, userId: string) {
    return (
      b.confirmedBy === userId &&
      (b.status === BookingStatus.CONFIRMED || b.status === BookingStatus.COMPLETED)
    );
  }

  private bookingView(
    b: Booking,
    row: { property: Property; assignment: AgentAssignment },
    userId: string,
  ) {
    const card = this.propertyCard(row.property);
    const acceptedByMe = this.acceptedBy(b, userId);
    // One they've accepted keeps the share it was accepted with.
    const pct = (acceptedByMe && b.agentCut?.commissionPct) || row.assignment.commissionPct;
    const shareAmount = Math.round((b.agreedRent ?? card.price) * pct) / 100;
    return {
      id: b.id,
      bookingReference: b.bookingReference,
      status: b.status,
      moveInDate: b.moveInDate,
      numberOfPeople: b.numberOfPeople,
      specialRequests: b.specialRequests,
      createdAt: b.createdAt,
      confirmedAt: b.confirmedAt,
      completedAt: b.completedAt,
      paymentWindowExpiresAt: b.paymentWindowExpiresAt,
      renewedFromId: b.renewedFromId,
      agreedRent: b.agreedRent,
      paidAt: b.payments?.find((p) => p.status === PaymentStatus.SUCCESS && (!p.renewalId || !!b.renewedFromId))?.paidAt ?? null,
      tenant: toPublicUser(b.user),
      property: card,
      ...this.scopeView(row.assignment),
      acceptedByMe,
      /** The agent's share of one rent period at the listed price. */
      shareAmount,
      /** What this booking earns the agent: the share if they accepted it, else 0. */
      commissionAmount: acceptedByMe ? shareAmount : 0,
    };
  }

  async myProperties(userId: string) {
    const rows = await this.propertiesFor(await this.activeAssignments(userId));
    const mine = rows.length
      ? await this.bookingRepo.find({
          where: {
            propertyId: In(rows.map((r) => r.property.id)),
            confirmedBy: userId,
            status: In([BookingStatus.CONFIRMED, BookingStatus.COMPLETED]),
          },
          select: { id: true, propertyId: true },
        })
      : [];
    const acceptedHere = new Set(mine.map((b) => b.propertyId));
    // Everything filled in so far, to say where they stopped.
    const drafts = rows.filter((r) => r.property.status === PropertyStatus.DRAFT).map((r) => r.property.id);
    const started = new Map(
      (drafts.length ? await this.propertyRepo.find({ where: { id: In(drafts) }, relations: ['media', 'spaceOverview', 'area', 'amenities', 'rentalConditions', 'rentalConditions.customFees', 'rulesPreferences'] }) : []).map((p) => [p.id, p]),
    );
    const down = await takenDownHomes(this.dataSource.manager, rows.map((r) => r.property.id));
    return rows.map(({ property, assignment }) => ({
      ...this.propertyCard(property),
      takenDown: down.get(property.id) ?? null,
      draft: started.get(property.id) ?? null,
      ...this.scopeView(assignment),
      /** The agent accepted a live booking here, so they earn on it. */
      acceptedByMe: acceptedHere.has(property.id),
    }));
  }

  /** Bookings on the properties of landlords who let this agent handle bookings. */
  async myBookings(userId: string, status?: BookingStatus) {
    const assignments = (await this.activeAssignments(userId)).filter(
      (a) => a.permissions?.bookings,
    );
    const rows = await this.propertiesFor(assignments);
    if (!rows.length) return [];
    const byProperty = new Map(rows.map((r) => [r.property.id, r]));

    const bookings = await this.bookingRepo.find({
      where: {
        propertyId: In([...byProperty.keys()]),
        ...(status && { status }),
      },
      relations: ['user', 'payments'],
      order: { createdAt: 'DESC' },
      take: 200,
    });
    return bookings.map((b) => this.bookingView(b, byProperty.get(b.propertyId)!, userId));
  }

  /** Full details of one property the agent looks after, with its bookings. */
  async myProperty(userId: string, propertyId: string) {
    const assignments = await this.activeAssignments(userId);
    const assignment = assignments.find(
      (a) => !a.propertyIds?.length || a.propertyIds.includes(propertyId),
    );
    const property = assignment
      ? await this.propertyRepo.findOne({
          where: { id: propertyId, landlordId: assignment.landlordId, removedAt: IsNull() },
          relations: [
            'media',
            'spaceOverview',
            'area',
            'amenities',
            'rentalConditions',
            'rentalConditions.customFees',
            'rulesPreferences',
          ],
        })
      : null;
    if (!assignment || !property) throw new NotFoundException('Property not found');
    if (property.status === PropertyStatus.DRAFT && property.listedById !== userId) {
      if (property.takenFromId !== userId) throw new NotFoundException('Property not found');
      // They started it, so they see that it's gone, and nothing the landlord has put in since.
      return { ...this.propertyCard(property), ...this.scopeView(assignment), takenAt: property.takenAt, bookings: [], acceptedByMe: false };
    }

    const row = { property, assignment };
    const bookings = assignment.permissions?.bookings
      ? await this.bookingRepo.find({
          where: { propertyId },
          relations: ['user', 'payments'],
          order: { createdAt: 'DESC' },
          take: 50,
        })
      : [];
    const { landlord: _landlord, bookings: _b, ...details } = property;
    return {
      ...details,
      takenDown: (await takenDownHomes(this.dataSource.manager, [propertyId])).get(propertyId) ?? null,
      price: Number(property.price),
      ...this.scopeView(assignment),
      image: property.media?.imageUrls?.[0] ?? null,
      bookings: bookings.map((b) => this.bookingView(b, row, userId)),
      acceptedByMe: bookings.some((b) => this.acceptedBy(b, userId)),
    };
  }

  /** The agent's own checklist for a home they look after. */
  async tick(userId: string, propertyId: string, checks: AgentChecks): Promise<AgentChecks> {
    const home = await this.myProperty(userId, propertyId);
    const agentChecks = 'agentChecks' in home ? home.agentChecks : null;
    const ticked = Object.fromEntries(Object.entries(checks).filter(([, on]) => on !== undefined));
    const next = { ...agentChecks, ...ticked };
    await this.propertyRepo.update(propertyId, { agentChecks: next });
    return next;
  }

  /**
   * Can this user act for a property's landlord? Used by the bookings
   * module to let agents see and answer bookings they're allowed to.
   */
  async canAgentDo(
    userId: string,
    propertyId: string,
    permission: keyof AgentPermissions,
  ): Promise<boolean> {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
      select: { id: true, landlordId: true },
    });
    if (!property) return false;
    const assignments = await this.activeAssignments(userId);
    return assignments.some(
      (a) =>
        a.landlordId === property.landlordId &&
        a.permissions?.[permission] &&
        (!a.propertyIds?.length || a.propertyIds.includes(propertyId)),
    );
  }

  /** Every home this agent looks after. */
  async homesOf(userId: string): Promise<string[]> {
    return (await this.propertiesFor(await this.activeAssignments(userId))).map((x) => x.property.id);
  }

  /**
   * The agent who looks after a home right now, if any. On these homes only
   * the agent answers requests and shows the home; the landlord can view.
   */
  async agentLookingAfter(propertyId: string): Promise<{
    userId: string;
    agentId: string;
    email: string;
    name: string | null;
    commissionPct: number;
  } | null> {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
      select: { id: true, landlordId: true },
    });
    if (!property) return null;
    const assignments = await this.assignmentRepo.find({
      where: { landlordId: property.landlordId, status: AssignmentStatus.ACTIVE, agent: { status: AgentStatus.ACTIVE } },
      relations: ['agent', 'agent.user'],
      order: { createdAt: 'DESC' },
    });
    const a = assignments.find(
      (x) => x.agent && x.permissions?.bookings && (!x.propertyIds?.length || x.propertyIds.includes(propertyId)),
    );
    if (!a?.agent) return null;
    return {
      userId: a.agent.userId,
      agentId: a.agent.id,
      email: a.agent.user?.email,
      name: a.agent.user?.name ?? null,
      commissionPct: a.commissionPct,
    };
  }

  /** The user behind an agent profile. */
  async userOf(agentId: string): Promise<string | null> {
    return (await this.agentRepo.findOne({ where: { id: agentId }, select: { id: true, userId: true } }))?.userId ?? null;
  }

  // ─── Money: the agent's cut of the landlord's rent ─────────

  /**
   * Who earns on a booking, and how much (percent of the rent). Only the
   * agent who accepted it, under an assignment that was live for this
   * property when they did. Used by payments to split the landlord's rent.
   */
  agentCutForBooking(booking: Accepted) {
    return agentCutAt(this.dataSource.manager, booking);
  }

  /**
   * The agent's share to show the landlord on a booking: what the payment
   * will take once someone has said yes, or before that, what the agent
   * looking after the home would earn by saying yes.
   */
  async shareForBooking(
    booking: Accepted,
  ): Promise<{ name: string | null; pct: number } | null> {
    if (!booking.confirmedBy) {
      const agent = await this.agentLookingAfter(booking.propertyId);
      return agent && agent.commissionPct > 0 ? { name: agent.name, pct: agent.commissionPct } : null;
    }
    const cut = await this.agentCutForBooking(booking);
    if (!cut) return null;
    const agent = await this.agentRepo.findOne({ where: { id: cut.agentId }, relations: ['user'] });
    return { name: agent?.user?.name ?? null, pct: cut.commissionPct };
  }

  private commissionView(a: PaymentAllocation & { payment?: Payment }) {
    const booking = a.booking;
    return {
      id: a.id,
      amountKobo: Number(a.amountKobo),
      status: a.status,
      releasedAt: a.releasedAt,
      releaseReference: a.releaseReference,
      refundedAt: a.refundedAt,
      ...shareStage(a, a.payment?.paidAt),
      /** Refunded after TuCasa had already paid the agent: to win back. */
      toRecover: !!a.refundedAt && !!a.releasedAt && !a.recoveredAt,
      paidByTenantAt: a.payment?.paidAt ?? null,
      currency: a.payment?.currency ?? 'NGN',
      agentAssignmentId: a.agentAssignmentId,
      booking: booking
        ? {
            id: booking.id,
            bookingReference: booking.bookingReference,
            moveInDate: booking.moveInDate,
            tenant: toPublicUser(booking.user),
            property: booking.property ? this.propertyCard(booking.property) : null,
          }
        : null,
    };
  }

  /** Commission rows the tenant has actually paid for. */
  private paidCommissions() {
    return this.allocationRepo
      .createQueryBuilder('a')
      .innerJoinAndSelect(
        'a.payment',
        'payment',
        '(payment.status = :paid OR a.refundedAt IS NOT NULL)',
        { paid: PaymentStatus.SUCCESS },
      )
      .leftJoinAndSelect('a.booking', 'booking')
      .leftJoinAndSelect('booking.user', 'tenant')
      .leftJoinAndSelect('booking.property', 'property')
      .leftJoinAndSelect('property.media', 'media')
      .where('a.type = :type', { type: AllocationType.AGENT_COMMISSION })
      .orderBy('payment.paidAt', 'DESC');
  }

  /** The signed-in agent's earnings: owed, paid, and payout details. */
  async myEarnings(userId: string) {
    const agent = await this.agentRepo.findOne({ where: { userId } });
    if (!agent) throw new NotFoundException('Agent profile not found');
    const rows = await this.paidCommissions()
      .andWhere('a.agentId = :agentId', { agentId: agent.id })
      .getMany();
    const transfers = await this.latestTransfers(rows.map((r) => r.id));
    const shares = rows.map((r) => {
      const view = this.commissionView(r);
      const last = transfers.get(r.id);
      const failed = view.stage === 'available' && !!last && [PayoutStatus.FAILED, PayoutStatus.REVERSED].includes(last.status);
      return { ...view, kind: 'rent' as const, payoutFailure: failed ? bankProblem(last.failureReason) : null };
    });
    const inspections = (await inspectionEarnings(this.dataSource, userId)).map((e) => ({
      id: `inspection:${e.viewing.id}`,
      kind: 'inspection' as const,
      amountKobo: e.amountKobo,
      stage: e.stage,
      availableAt: null,
      releasedAt: e.releasedAt,
      refundedAt: null,
      toRecover: false,
      paidByTenantAt: e.viewing.startsAt,
      currency: 'NGN',
      payoutFailure: e.failure,
      booking: {
        id: e.viewing.bookingId,
        bookingReference: null,
        moveInDate: null,
        tenant: toPublicUser(e.viewing.tenant),
        property: e.viewing.property ? this.propertyCard(e.viewing.property) : null,
      },
    }));
    const items = [...shares, ...inspections].sort((a, b) => Number(b.paidByTenantAt ?? 0) - Number(a.paidByTenantAt ?? 0));
    const sum = (stage: string) =>
      items.filter((i) => i.stage === stage).reduce((t, i) => t + i.amountKobo, 0);
    return {
      /** Inspections at a home we're checking. */
      heldKobo: sum('held'),
      /** Tenant paid less than two working days ago: not approved yet. */
      pendingKobo: sum('pending'),
      owedKobo: sum('available'),
      paidKobo: sum('paid'),
      /** Paid out, then the tenant was refunded: TuCasa may take it back. */
      toRecoverKobo: items.filter((i) => i.toRecover).reduce((t, i) => t + i.amountKobo, 0),
      items,
      payoutDetails: {
        bankName: agent.payoutBankName,
        bankCode: agent.payoutBankCode,
        accountNumber: agent.payoutAccountNumber,
        accountName: agent.payoutAccountName,
        checked: !!agent.payoutBankCode,
        waitsUntil: await accountWaitsUntil(this.dataSource.manager, userId),
      },
    };
  }

  /** Admin: every agent commission tenants have paid for. */
  async listCommissions(status?: AllocationStatus) {
    const qb = this.paidCommissions();
    if (status) qb.andWhere('a.status = :status', { status });
    const rows = await qb.getMany();
    const agentIds = [...new Set(rows.map((r) => r.agentId).filter((v): v is string => !!v))];
    const agents = agentIds.length
      ? await this.agentRepo.find({ where: { id: In(agentIds) }, relations: ['user'] })
      : [];
    const byId = new Map(agents.map((a) => [a.id, a]));
    const transfers = await this.latestTransfers(rows.map((r) => r.id));
    return rows.map((r) => {
      const agent = r.agentId ? byId.get(r.agentId) : undefined;
      return {
        ...this.commissionView(r),
        agent: agent
          ? {
              id: agent.id,
              kind: agent.kind,
              user: toPublicUser(agent.user),
              payoutDetails: {
                bankName: agent.payoutBankName,
                bankCode: agent.payoutBankCode,
                accountNumber: agent.payoutAccountNumber,
                accountName: agent.payoutAccountName,
                checked: !!agent.payoutBankCode,
              },
            }
          : null,
        transfer: transferView(transfers.get(r.id)),
      };
    });
  }

  /**
   * Admin records that TuCasa sent an agent their commission (outside the
   * app, e.g. a bank transfer). Moves it from payable to paid in the ledger.
   */
  /** Latest Paystack/manual payout attempt per share, for the admin list. */
  private async latestTransfers(allocationIds: string[]) {
    const map = new Map<string, Payout>();
    if (!allocationIds.length) return map;
    const rows = await this.dataSource.getRepository(Payout).find({
      where: { allocationId: In(allocationIds) },
      order: { createdAt: 'DESC' },
    });
    for (const p of rows) if (p.allocationId && !map.has(p.allocationId)) map.set(p.allocationId, p);
    return map;
  }

  async markCommissionPaid(id: string, adminId: string, dto: MarkCommissionPaidDto) {
    await this.dataSource.transaction(async (em) => {
      const a = await em.findOne(PaymentAllocation, {
        where: { id, type: AllocationType.AGENT_COMMISSION },
        lock: { mode: 'pessimistic_write' },
      });
      if (!a) throw new NotFoundException('Commission not found');
      if (a.status !== AllocationStatus.HELD) {
        throw new ConflictException('This commission has already been settled');
      }
      if (await em.exists(Payout, { where: { allocationId: a.id, status: PayoutStatus.PROCESSING } })) {
        throw new ConflictException('A Paystack transfer for this is on its way. Wait for it to finish.');
      }
      // Settled by hand: it no longer waits for approval.
      await em.delete(Payout, { allocationId: a.id, status: PayoutStatus.ELIGIBLE });
      const payment = await em.findOne(Payment, { where: { id: a.paymentId } });
      const { stage, availableAt } = shareStage(a, payment?.paidAt);
      if (stage === 'pending') {
        throw new BadRequestException(
          `This commission is on hold until ${availableAt?.toDateString()}, two working days after the tenant paid.`,
        );
      }
      a.status = AllocationStatus.RELEASED;
      a.releasedAt = new Date();
      a.releaseReference = dto.reference.trim();
      a.releasedById = adminId;
      await em.save(a);
      const base = {
        bookingId: a.bookingId,
        paymentId: a.paymentId,
        amountKobo: a.amountKobo,
        metadata: { allocationId: a.id, agentId: a.agentId, reference: a.releaseReference },
      };
      await em.save(
        em.create(LedgerEntry, [
          {
            ...base,
            accountCode: LedgerAccountCode.AGENT_COMMISSION_PAYABLE,
            entryType: LedgerEntryType.DEBIT,
            description: `Agent commission paid out for booking ${a.bookingId}`,
          },
          {
            ...base,
            accountCode: LedgerAccountCode.AGENT_PAYOUT_PAID,
            entryType: LedgerEntryType.CREDIT,
            description: `Agent commission paid out for booking ${a.bookingId}`,
          },
        ]),
      );
    });
    const [row] = await this.paidCommissions().andWhere('a.id = :id', { id }).getMany();
    return this.commissionView(row);
  }

  /** Landlord view: what each of their agents has earned from their rent. */
  /** How many requests each of a landlord's homes got since a day. */
  private async requestsPerHome(landlordId: string, since: Date) {
    const rows = await this.bookingRepo
      .createQueryBuilder('b')
      .innerJoin('b.property', 'p')
      .select('p.id', 'home')
      .addSelect('COUNT(*)', 'count')
      .where('p.landlordId = :landlordId AND b.createdAt >= :since', { landlordId, since })
      .groupBy('p.id')
      .getRawMany<{ home: string; count: string }>();
    return new Map(rows.map((r) => [r.home, Number(r.count)]));
  }

  async earnedByAssignment(assignmentIds: string[], since?: Date) {
    if (!assignmentIds.length) return new Map<string, number>();
    const qb = this.paidCommissions().andWhere('a.agentAssignmentId IN (:...ids)', { ids: assignmentIds });
    if (since) qb.andWhere('payment.paidAt >= :since', { since });
    const rows = await qb.getMany();
    const totals = new Map<string, number>();
    rows.forEach((r) =>
      totals.set(r.agentAssignmentId!, (totals.get(r.agentAssignmentId!) ?? 0) + Number(r.amountKobo)),
    );
    return totals;
  }

  // ─── Notifications (best-effort emails) ────────────────────

  private nameOf(user?: Pick<Users, 'firstName' | 'lastName' | 'name' | 'email'> | null) {
    return (
      [user?.firstName, user?.lastName].filter(Boolean).join(' ') ||
      user?.name ||
      user?.email ||
      'Someone'
    );
  }

  /** Never throws: a failed email must not fail the action that caused it. */
  private notify(
    to: string | null | undefined,
    subject: string,
    paragraphs: string[],
    link?: { url: string; label: string },
    kind?: string,
  ) {
    if (!to) return;
    this.mail
      .sendAgentNotice(to, subject, paragraphs, link, undefined, false, kind)
      .catch((err) => this.logger.warn(`Notice "${subject}" to ${to} failed: ${err?.message ?? err}`));
  }

  private async loadAssignment(id: string) {
    return this.assignmentRepo.findOne({
      where: { id },
      relations: ['agent', 'agent.user', 'landlord', 'landlord.user'],
    });
  }

  private landlordAgentsLink() {
    return { url: `${this.siteUrl()}/landlord/agents`, label: 'See your agents' };
  }

  private portalLink(label = 'Open the agent portal') {
    return { url: this.agentPortalUrl(), label };
  }

  private async notifyAssigned(assignmentId: string) {
    try {
      const a = await this.loadAssignment(assignmentId);
      if (!a?.agent) return;
      const landlord = this.landlordName(a.landlord);
      const agent = this.nameOf(a.agent.user);
      this.notify(
        a.agent.user?.email,
        `You now look after ${landlord}'s properties`,
        [
          `TuCasa has assigned you to ${landlord}. You earn ${a.commissionPct}% of the rent on bookings you accept for them.`,
        ],
        this.portalLink(),
      );
      this.notify(
        a.landlord?.user?.email,
        `${agent} is your TuCasa caretaker`,
        [
          `TuCasa has assigned ${agent} to look after your properties. They earn ${a.commissionPct}% of the rent on bookings they accept, paid out of that rent.`,
          'You can change what they can do, or remove them, from your Agents page.',
        ],
        this.landlordAgentsLink(),
      );
    } catch (err) {
      this.logger.warn(`notifyAssigned failed: ${(err as Error).message}`);
    }
  }

  private async notifyEnded(assignmentId: string) {
    try {
      const a = await this.loadAssignment(assignmentId);
      if (!a?.agent) return;
      const landlord = this.landlordName(a.landlord);
      this.notify(a.agent.user?.email, `You no longer look after ${landlord}'s properties`, [
        `Your work for ${landlord} has ended. Commission you already earned is still paid to you. Inspections still to come are now shown by someone else.`,
      ]);
    } catch (err) {
      this.logger.warn(`notifyEnded failed: ${(err as Error).message}`);
    }
  }

  private async notifyRequestDeclined(request: AgentRequest) {
    try {
      const landlord = await this.landlordRepo.findOne({
        where: { id: request.landlordId },
        relations: ['user'],
      });
      this.notify(
        landlord?.user?.email,
        'About your caretaker request',
        [
          "We can't assign a TuCasa caretaker to you right now.",
          ...(request.declineReason ? [request.declineReason] : []),
          'You can ask again later, or add an agent you know from your Agents page.',
        ],
        this.landlordAgentsLink(),
      );
    } catch (err) {
      this.logger.warn(`notifyRequestDeclined failed: ${(err as Error).message}`);
    }
  }

  private async notifyInviteAnswered(assignmentId: string, invitee: Users, accepted: boolean) {
    try {
      const a = await this.loadAssignment(assignmentId);
      const name = this.nameOf(invitee);
      this.notify(
        a?.landlord?.user?.email,
        accepted ? `${name} is now your agent` : `${name} declined to be your agent`,
        [
          accepted
            ? `${name} accepted your invitation. They earn ${a?.commissionPct}% of the rent on bookings they accept.`
            : `${name} declined your invitation to be your agent.`,
        ],
        this.landlordAgentsLink(),
      );
    } catch (err) {
      this.logger.warn(`notifyInviteAnswered failed: ${(err as Error).message}`);
    }
  }

  /** Live assignments that let agents handle bookings for this property. */
  private async bookingAgentsFor(propertyId: string) {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
      select: { id: true, landlordId: true },
    });
    if (!property) return [];
    const assignments = await this.assignmentRepo.find({
      where: {
        landlordId: property.landlordId,
        status: AssignmentStatus.ACTIVE,
        agent: { status: AgentStatus.ACTIVE },
      },
      relations: ['agent', 'agent.user'],
      order: { createdAt: 'ASC' },
    });
    return assignments.filter(
      (a) =>
        a.permissions?.bookings &&
        (!a.propertyIds?.length || a.propertyIds.includes(propertyId)),
    );
  }

  /** A tenant asked to book: tell the agents who can answer it, or the landlord when nobody looks after the home. */
  async notifyNewBooking(bookingId: string) {
    try {
      const booking = await this.bookingRepo.findOne({
        where: { id: bookingId },
        relations: ['user', 'property', 'property.landlord', 'property.landlord.user'],
      });
      if (!booking) return;
      const tenant = this.nameOf(booking.user);
      const home = theHome(booking.property);
      const landlord = booking.property.landlord?.user;
      const subject = `${tenant} asked to rent ${home}`;
      const moving = `They want to move in on ${longDay(String(booking.moveInDate))}.`;
      const agents = await this.bookingAgentsFor(booking.propertyId);
      for (const a of agents) {
        this.notify(
          a.agent?.user?.email,
          subject,
          [`Answer for ${this.nameOf(landlord)} within a day. ${moving}`, `If you say yes, you earn ${a.commissionPct}% of the rent once they pay.`],
          { url: `${this.agentPortalUrl()}/bookings/${booking.id}`, label: 'Answer the request' },
          'request',
        );
      }
      if (!agents.length)
        this.notify(landlord?.email, subject, [`Say yes or no within a day. ${moving}`], {
          url: `${this.siteUrl()}/landlord/bookings/${booking.id}/manage`,
          label: 'Answer the request',
        }, 'request');
    } catch (err) {
      this.logger.warn(`notifyNewBooking failed: ${(err as Error).message}`);
    }
  }

  /** A tenant sent a document again: tell whoever answers the request. */
  async notifyDocumentSent(bookingId: string, document: string, again = true) {
    try {
      const booking = await this.bookingRepo.findOneOrFail({ where: { id: bookingId }, relations: ['user', 'property', 'property.landlord', 'property.landlord.user'] });
      const tenant = this.nameOf(booking.user);
      const agents = await this.bookingAgentsFor(booking.propertyId);
      const to = agents.length
        ? agents.map((a) => ({ email: a.agent?.user?.email, url: `${this.agentPortalUrl()}/bookings/${booking.id}` }))
        : [{ email: booking.property.landlord?.user?.email, url: `${this.siteUrl()}/landlord/bookings/${booking.id}/manage` }];
      for (const t of to) this.notify(t.email, `${tenant} sent ${again ? `their ${lower(document)} again` : `the ${lower(document)} you asked for`}`, [`It's with ${tenant}'s request for ${theHome(booking.property)}.`], { url: t.url, label: 'See the request' });
    } catch (err) {
      this.logger.warn(`notifyDocumentSent failed: ${(err as Error).message}`);
    }
  }

  /** An agent accepted or declined a booking: tell the landlord. */
  async notifyAgentAnswered(bookingId: string, agentUser: Users, status: BookingStatus) {
    if (status !== BookingStatus.CONFIRMED && status !== BookingStatus.REJECTED) return;
    try {
      const booking = await this.bookingRepo.findOne({
        where: { id: bookingId },
        relations: ['user', 'property', 'property.landlord', 'property.landlord.user'],
      });
      if (!booking) return;
      const agent = this.nameOf(agentUser);
      const tenant = this.nameOf(booking.user);
      const accepted = status === BookingStatus.CONFIRMED;
      this.notify(
        booking.property?.landlord?.user?.email,
        `${agent} ${accepted ? 'accepted' : 'declined'} ${tenant}'s booking`,
        [
          accepted
            ? `${agent} accepted ${tenant}'s booking (${booking.bookingReference}). ${tenant} has 7 days to view and pay, and the landlord can undo this yes until they pay. ${agent}'s share comes out of the rent once they do.`
            : `${agent} declined ${tenant}'s booking (${booking.bookingReference}).`,
        ],
        { url: `${this.siteUrl()}/landlord/bookings`, label: 'See your bookings' },
      );
    } catch (err) {
      this.logger.warn(`notifyAgentAnswered failed: ${(err as Error).message}`);
    }
  }

  /**
   * The landlord undid the agent's yes. The agent sees the reason and note;
   * the tenant gets a gentle message and any viewing fee back.
   */
  async notifyApprovalUndone(bookingId: string, reason: string, note?: string) {
    try {
      const booking = await this.bookingRepo.findOne({ where: { id: bookingId }, relations: ['user'] });
      if (!booking) return;
      const agentUser = booking.confirmedBy
        ? (await this.agentRepo.findOne({ where: { userId: booking.confirmedBy }, relations: ['user'] }))?.user
        : null;
      const tenant = this.nameOf(booking.user);
      this.notify(agentUser?.email, `The landlord undid your yes for ${tenant}`, [
        `Reason: ${reason}.`,
        ...(note?.trim() ? [`Their note: ${note.trim()}`] : []),
        `${tenant} has been told the landlord decided not to go ahead.`,
      ]);
      this.notify(booking.user?.email, 'Update on your request', [
        'The landlord has decided not to go ahead with this home. Any inspection fee you paid is on its way back to you.',
        'Other homes near you are still open to request.',
      ], { url: `${this.siteUrl()}/tenant/booking`, label: 'See your requests' });
    } catch (err) {
      this.logger.warn(`notifyApprovalUndone failed: ${(err as Error).message}`);
    }
  }

  /**
   * Who the tenant deals with for a booking: the agent who accepted it, or
   * else the agent looking after the property's bookings. Contact details
   * only once the booking is accepted.
   */
  async contactForBooking(booking: Pick<Booking, 'confirmedBy' | 'propertyId' | 'status'>) {
    let agent: AgentProfile | null = null;
    if (booking.confirmedBy) {
      agent = await this.agentRepo.findOne({
        where: { userId: booking.confirmedBy },
        relations: ['user'],
      });
    }
    if (!agent) {
      const [first] = await this.bookingAgentsFor(booking.propertyId);
      agent = first?.agent ?? null;
    }
    if (!agent?.user) return null;
    const accepted =
      booking.status === BookingStatus.CONFIRMED || booking.status === BookingStatus.COMPLETED;
    return {
      name: this.nameOf(agent.user),
      kind: agent.kind,
      image: agent.user.image ?? null,
      email: accepted ? agent.user.email : null,
      phoneNumber: accepted ? (agent.phoneNumber ?? agent.user.phoneNumber ?? null) : null,
    };
  }

  // ─── Refunds ───────────────────────────────────────────────
  // PaymentsService.reverseAllocations takes the share back; this tells the agent.

  async notifyCommissionReversed(allocationId: string, paidOut: boolean) {
    try {
      const a = await this.allocationRepo.findOne({
        where: { id: allocationId },
        relations: ['booking', 'payment'],
      });
      if (!a?.agentId) return;
      const agent = await this.agentRepo.findOne({ where: { id: a.agentId }, relations: ['user'] });
      const amount = new Intl.NumberFormat('en-NG', {
        style: 'currency',
        currency: a.payment?.currency ?? 'NGN',
        maximumFractionDigits: 0,
      }).format(Number(a.amountKobo) / 100);
      this.notify(
        agent?.user?.email,
        `Booking ${a.booking?.bookingReference ?? ''} was refunded`,
        [
          `The tenant's payment for booking ${a.booking?.bookingReference ?? ''} was refunded, so your ${amount} share no longer applies.`,
          paidOut
            ? 'TuCasa had already sent you this amount. Our team will contact you about it.'
            : "It won't be paid to you.",
        ],
        { url: `${this.agentPortalUrl()}/earnings`, label: 'See your earnings' },
      );
    } catch (err) {
      this.logger.warn(`notifyCommissionReversed failed: ${(err as Error).message}`);
    }
  }
}

/** How the admin lists show a share's latest payout attempt. */
export function transferView(p?: Payout | null) {
  if (!p) return null;
  return {
    status: p.status,
    method: p.method,
    reference: p.reference,
    failureReason: p.failureReason ?? null,
    createdAt: p.createdAt,
    processedAt: p.processedAt ?? null,
  };
}
