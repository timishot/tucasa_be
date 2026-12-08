// modules/agents/agents.service.ts
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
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
import {
  AgentListQueryDto,
  AssignmentListQueryDto,
  CreateAgentRequestDto,
  CreateAssignmentDto,
  CreateTucasaAgentDto,
  InviteAgentDto,
  UpdateAgentDto,
  UpdateAssignmentDto,
} from '@/common/dto/agent.dto';
import { MailService } from '@/modules/mail/mail.service';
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
    private readonly dataSource: DataSource,
    private readonly mail: MailService,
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
    return this.listAssignments({ landlordId: landlord.id });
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
      throw new BadRequestException('This agent is suspended');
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
    a.status = AssignmentStatus.ENDED;
    a.endedAt = new Date();
    await this.assignmentRepo.save(a);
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

    const saved = await this.requestRepo.save(
      this.requestRepo.create({
        landlordId: landlord.id,
        note: dto.note ?? null,
        areas: dto.areas ?? null,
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
    const assignment = await this.assignTucasaAgent(
      { landlordId: request.landlordId, agentId, permissions: permissions as AgentPermissions },
      adminId,
      AssignmentSource.LANDLORD_REQUEST,
      request.id,
    );
    request.status = AgentRequestStatus.ASSIGNED;
    request.assignmentId = assignment.id;
    request.handledById = adminId;
    await this.requestRepo.save(request);
    return { request: this.requestView(request), assignment };
  }

  async declineRequest(id: string, adminId: string, reason?: string) {
    const request = await this.findOpenRequestOrFail(id);
    request.status = AgentRequestStatus.DECLINED;
    request.declineReason = reason ?? null;
    request.handledById = adminId;
    return this.requestView(await this.requestRepo.save(request));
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
    if (!user) {
      throw new NotFoundException(
        'No TuCasa account uses this email. Ask them to sign up first, then invite them again.',
      );
    }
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
        status: AssignmentStatus.PENDING,
        source: AssignmentSource.LANDLORD_INVITE,
        createdById: landlordUserId,
      }),
    );

    // Best effort: the invite also shows on the invitee's invites page.
    const landlordName =
      [landlord.user?.firstName, landlord.user?.lastName].filter(Boolean).join(' ') ||
      landlord.user?.name ||
      'A landlord';
    const site = process.env.FRONTEND_URL ?? getAllowedOrigins()[0];
    this.mail
      .sendAgentInviteEmail(user.email, landlordName, dto.commissionPct, `${site}/agent-invite`)
      .catch((err) =>
        this.logger.warn(`Agent invite email to ${user.email} failed: ${err?.message ?? err}`),
      );

    return this.getAssignment(saved.id);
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
    if (dto.commissionPct !== undefined) {
      if (a.agent.kind === AgentKind.TUCASA && dto.commissionPct !== a.commissionPct) {
        throw new BadRequestException('TuCasa caretakers always earn 10%');
      }
      a.commissionPct = dto.commissionPct;
    }
    if (dto.permissions) a.permissions = this.permissionsOrDefault(dto.permissions);
    if (dto.propertyIds !== undefined) {
      a.propertyIds = dto.propertyIds.length ? dto.propertyIds : null;
    }
    await this.assignmentRepo.save(a);
    return this.getAssignment(id);
  }

  /** Invitations waiting for the signed-in person's answer. */
  async listMyInvites(userId: string) {
    const invites = await this.assignmentRepo.find({
      where: { status: AssignmentStatus.PENDING, agent: { userId } },
      relations: ['agent', 'agent.user', 'landlord', 'landlord.user'],
      order: { createdAt: 'DESC' },
    });
    return invites.map((a) => this.assignmentView(a));
  }

  private async findMyInviteOrFail(id: string, userId: string) {
    const a = await this.assignmentRepo.findOne({ where: { id }, relations: ['agent'] });
    if (!a || a.agent?.userId !== userId) throw new NotFoundException('Invitation not found');
    if (a.status !== AssignmentStatus.PENDING) {
      throw new ConflictException('This invitation has already been answered');
    }
    return a;
  }

  /** Accept: the assignment starts and the account becomes an agent. */
  async acceptInvite(id: string, user: Users) {
    const a = await this.findMyInviteOrFail(id, user.id);
    if (user.role === Role.ADMIN || user.role === Role.LANDLORD) {
      throw new BadRequestException(
        'Landlord and admin accounts cannot be agents. Use a separate account.',
      );
    }
    await this.dataSource.transaction(async (em) => {
      await em.update(Users, { id: user.id }, { role: Role.AGENT });
      await em.update(AgentAssignment, { id: a.id }, { status: AssignmentStatus.ACTIVE });
    });
    return this.getAssignment(id);
  }

  async declineInvite(id: string, userId: string) {
    const a = await this.findMyInviteOrFail(id, userId);
    a.status = AssignmentStatus.ENDED;
    a.endedAt = new Date();
    await this.assignmentRepo.save(a);
    return this.getAssignment(id);
  }
}
