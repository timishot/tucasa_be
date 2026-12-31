// modules/agents/agents.service.ts
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, MoreThan, Repository } from 'typeorm';
import { Users } from '@database/entities';
import { Role } from '@/common/enums/role.enum';
import { Landlord } from '@entities/landlord/landlord.entity';
import { AgentKind, AgentProfile, AgentStatus, TUCASA_AGENT_COMMISSION_PCT } from '@entities/agent/agent-profile.entity';
import { AgentAssignment, AgentPermissions, AssignmentSource, AssignmentStatus } from '@entities/agent/agent-assignment.entity';
import { AgentRequest, AgentRequestStatus } from '@entities/agent/agent-request.entity';
import { AgentChecks, Property, PropertyStatus } from '@entities/property/property.entity';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { PaymentStatus } from '@entities/payments';
import { AgentListQueryDto, AssignmentListQueryDto, CreateAgentRequestDto, CreateAssignmentDto, UpdateAgentDto, UpdateAssignmentDto } from '@/common/dto/agent.dto';
import { theHome, whenInLagos } from '@/modules/notifications/notification-words';
import { Viewing, ViewingStatus } from '@entities/viewing/viewing.entity';
import { takenDownHomes } from '@/modules/viewings/taken-down';
import { AgentCommissionsService } from './agent-commissions.service';
import { AgentNoticesService } from './agent-notices.service';
import { agentPortalUrl, assignmentView, landlordName, nameOf, permissionsOrDefault, propertyCard, siteUrl, toPublicUser } from './agent-words';
import { agentCutAt, type Accepted } from './agent-cut';

@Injectable()
export class AgentsService {
  constructor(
    @InjectRepository(AgentProfile)
    private readonly agentRepo: Repository<AgentProfile>,
    @InjectRepository(AgentAssignment)
    private readonly assignmentRepo: Repository<AgentAssignment>,
    @InjectRepository(AgentRequest)
    private readonly requestRepo: Repository<AgentRequest>,
    @InjectRepository(Landlord)
    private readonly landlordRepo: Repository<Landlord>,
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
    @InjectRepository(Booking)
    private readonly bookingRepo: Repository<Booking>,
    private readonly dataSource: DataSource,
    private readonly notices: AgentNoticesService,
    private readonly commissions: AgentCommissionsService,
  ) {}

  // ─── Views ─────────────────────────────────────────────────

  private agentView(agent: AgentProfile, activeAssignments?: number) {
    const { user, assignments, ...rest } = agent;
    return {
      ...rest,
      user: toPublicUser(user),
      ...(activeAssignments !== undefined && { activeAssignments }),
      ...(assignments && {
        assignments: assignments.map((a) => assignmentView(a)),
      }),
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

  async findAgentOrFail(id: string): Promise<AgentProfile> {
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
  async updateAgent(id: string, dto: UpdateAgentDto) {
    const agent = await this.findAgentOrFail(id);
    // Someone who applied is let in, or not, on the applications page: after a meeting and an ID check.
    const working = [AgentStatus.ACTIVE, AgentStatus.SUSPENDED];
    if (dto.status !== undefined && !(working.includes(dto.status) && working.includes(agent.status)))
      throw new ConflictException('Answer their application on the Applications page');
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
    return assignments.map((a) => assignmentView(a));
  }

  /** The signed-in landlord's agents (current and past). */
  async listMyLandlordAssignments(userId: string) {
    const landlord = await this.findLandlordByUserOrFail(userId);
    const list = await this.listAssignments({ landlordId: landlord.id });
    const ids = list.map((a) => a.id);
    const now = new Date();
    const [earned, thisYear, asked] = await Promise.all([
      this.commissions.earnedByAssignment(ids),
      this.commissions.earnedByAssignment(ids, new Date(now.getFullYear(), 0, 1)),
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
        permissions: permissionsOrDefault(dto.permissions),
        status: AssignmentStatus.ACTIVE,
        source,
        requestId,
        createdById: adminId,
      }),
    );
    void this.notices.notifyAssigned(saved.id);
    return this.getAssignment(saved.id);
  }

  async getAssignment(id: string) {
    const a = await this.assignmentRepo.findOne({
      where: { id },
      relations: ['agent', 'agent.user', 'landlord', 'landlord.user'],
    });
    if (!a) throw new NotFoundException('Assignment not found');
    return assignmentView(a);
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
      void this.notices.notifyEnded(id);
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
    void this.notices.notifyAssigned(a.id);
    return this.getAssignment(a.id);
  }

  async declineRequest(id: string, adminId: string, reason?: string) {
    const request = await this.findOpenRequestOrFail(id);
    request.status = AgentRequestStatus.DECLINED;
    request.declineReason = reason ?? null;
    request.handledById = adminId;
    const saved = await this.requestRepo.save(request);
    void this.notices.notifyRequestDeclined(saved);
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

  // ─── Changing an assignment ────────────────────────────────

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
    if (dto.permissions) a.permissions = permissionsOrDefault(dto.permissions);
    if (dto.checksListings !== undefined) a.checksListings = dto.checksListings;
    if (dto.propertyIds !== undefined) {
      a.propertyIds = dto.propertyIds.length ? dto.propertyIds : null;
    }
    if (a.permissions.listings) a.listingAskedAt = null;
    await this.assignmentRepo.save(a);
    if (a.status === AssignmentStatus.ACTIVE) {
      if (before.pct !== a.commissionPct) void this.notices.notifyShareChanged(id, before.pct);
      const could = before.listings;
      const can = a.permissions.listings;
      if (could && !can) await this.handBackDrafts(a);
      await this.moveVisits(a);
      if (could !== can || (can && before.checks !== a.checksListings)) void this.notices.notifyListingChanged(id);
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
        name: next?.name ?? landlordName(landlord),
        link: next ? { url: `${agentPortalUrl()}/viewings`, label: 'See your inspections' } : { url: `${siteUrl()}/landlord/calendar`, label: 'See your calendar' },
        rows: [],
      };
      // Someone still paying hasn't booked yet.
      to.rows.push(...here.filter((v) => v.status !== ViewingStatus.AWAITING_PAYMENT));
      moved.set(hostUserId, to);
    }
    for (const to of moved.values()) {
      if (!to.rows.length) continue;
      const one = to.rows.length === 1;
      this.notices.notify(to.email, one ? 'You have a new inspection to show' : `You have ${to.rows.length} new inspections to show`, [
        `The agent who was going to show ${one ? 'it' : 'them'} no longer looks after ${one ? 'this home' : 'these homes'}, so ${one ? 'it is' : 'they are'} yours now, with the inspection ${one ? 'fee' : 'fees'}.`,
        ...to.rows.map((v) => `${theHome(v.property)}, ${whenInLagos(v.startsAt)}${v.status === ViewingStatus.REQUESTED ? '. Not confirmed yet' : ''}.`),
      ], to.link);
      for (const v of to.rows)
        this.notices.notify(v.tenant?.email, 'Someone else will show you the home', [`${to.name} now shows you ${theHome(v.property)}. The time, ${whenInLagos(v.startsAt)}, and your code stay the same.`], { url: `${siteUrl()}/tenant/booking`, label: 'See your bookings' });
    }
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

  private scopeView(a: AgentAssignment) {
    return {
      assignmentId: a.id,
      landlord: {
        id: a.landlordId,
        userId: a.landlord?.userId ?? null,
        name: landlordName(a.landlord),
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
    const card = propertyCard(row.property);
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
      ...propertyCard(property),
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
      return { ...propertyCard(property), ...this.scopeView(assignment), takenAt: property.takenAt, bookings: [], acceptedByMe: false };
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
      const [first] = await this.notices.bookingAgentsFor(booking.propertyId);
      agent = first?.agent ?? null;
    }
    if (!agent?.user) return null;
    const accepted =
      booking.status === BookingStatus.CONFIRMED || booking.status === BookingStatus.COMPLETED;
    return {
      name: nameOf(agent.user),
      kind: agent.kind,
      image: agent.user.image ?? null,
      email: accepted ? agent.user.email : null,
      phoneNumber: accepted ? (agent.phoneNumber ?? agent.user.phoneNumber ?? null) : null,
    };
  }

}
