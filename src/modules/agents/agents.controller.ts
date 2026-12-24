// modules/agents/agents.controller.ts
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AllowAnonymous, Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users } from '@/database/entities';
import {
  AgentChecksDto,
  AgentListQueryDto,
  AgentRequestListQueryDto,
  AgentBookingsQueryDto,
  CommissionListQueryDto,
  MarkCommissionPaidDto,
  PayoutDetailsDto,
  ApplyAgentDto,
  AssignmentListQueryDto,
  AssignRequestDto,
  CreateAgentRequestDto,
  CreateAssignmentDto,
  CreateTucasaAgentDto,
  DeclineRequestDto,
  InviteAgentDto,
  UpdateAssignmentDto,
  UpdateAgentDto,
} from '@/common/dto/agent.dto';
import { IdentityCheckService } from '@/modules/identity-check/identity-check.service';
import { AgentsService } from './agents.service';
import { StaffCan } from '@/modules/staff/staff-can';

@ApiTags('Agents')
@Controller('agents')
export class AgentsController {
  constructor(
    private readonly agents: AgentsService,
    private readonly identity: IdentityCheckService,
  ) {}

  @Get()
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'List agents (Admin only)' })
  list(@Query() query: AgentListQueryDto) {
    return this.agents.listAgents(query);
  }

  @Post()
  @StaffCan('agents', { item: 'agent', did: ({ body }) => `Added ${body.name ?? body.email ?? 'an agent'} as a TuCasa agent` })
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Make an existing account a TuCasa agent (Admin only)' })
  create(@Body() dto: CreateTucasaAgentDto, @CurrentUser() user: Users) {
    return this.agents.createTucasaAgent(dto, user.id);
  }

  @Post('apply')
  @Roles([ROLE.TENANT, ROLE.AGENT])
  @ApiOperation({ summary: 'Become an agent during onboarding (TuCasa or personal)' })
  apply(@Body() dto: ApplyAgentDto, @CurrentUser() user: Users) {
    return this.agents.apply(user, dto);
  }

  @Get('me/properties')
  @Roles([ROLE.AGENT])
  @ApiOperation({ summary: "Properties the signed-in agent looks after" })
  myProperties(@CurrentUser() user: Users) {
    return this.agents.myProperties(user.id);
  }

  @Get('me/properties/:id')
  @Roles([ROLE.AGENT])
  @ApiOperation({ summary: 'One property the signed-in agent looks after, in full' })
  myProperty(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.agents.myProperty(user.id, id);
  }

  @Patch('me/properties/:id/checks')
  @Roles([ROLE.AGENT])
  @ApiOperation({ summary: "Tick off the agent's checklist for a home" })
  tick(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AgentChecksDto, @CurrentUser() user: Users) {
    return this.agents.tick(user.id, id, dto);
  }

  @Get('me/bookings')
  @Roles([ROLE.AGENT])
  @ApiOperation({ summary: 'Bookings the signed-in agent may handle' })
  async myBookings(@CurrentUser() user: Users, @Query() query: AgentBookingsQueryDto) {
    const bookings = await this.agents.myBookings(user.id, query.status);
    const checked = await this.identity.checkedAmong(bookings.flatMap((b) => (b.tenant ? [b.tenant.id] : [])));
    return bookings.map((b) => ({ ...b, tenantIdChecked: !!b.tenant && checked.has(b.tenant.id) }));
  }

  @Get('me/earnings')
  @Roles([ROLE.AGENT])
  @ApiOperation({ summary: "The signed-in agent's commission: owed, paid, payout details" })
  myEarnings(@CurrentUser() user: Users) {
    return this.agents.myEarnings(user.id);
  }

  @Put('me/payout-details')
  @Roles([ROLE.AGENT])
  @ApiOperation({ summary: 'Where TuCasa should send your commission' })
  payoutDetails(@Body() dto: PayoutDetailsDto, @CurrentUser() user: Users) {
    return this.agents.updateMyPayoutDetails(user.id, dto);
  }

  @Get('me')
  @Roles([ROLE.AGENT])
  @ApiOperation({ summary: "The signed-in agent's profile and assignments" })
  me(@CurrentUser() user: Users) {
    return this.agents.getMyAgentProfile(user.id);
  }

  @Get(':id')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Agent with assignments (Admin only)' })
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.agents.getAgent(id);
  }

  @Patch(':id')
  @StaffCan('agents', { item: 'agent', did: ({ name, body }) => ({ suspended: `Paused ${name} as an agent`, active: `Let ${name} work as an agent again` })[body.status as string] ?? `Changed ${name}'s agent account` })
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Update or suspend an agent (Admin only)' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAgentDto) {
    return this.agents.updateAgent(id, dto);
  }
}

@ApiTags('Agents')
@Controller('agent-commissions')
export class AgentCommissionsController {
  constructor(private readonly agents: AgentsService) {}

  @Get()
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Agent commissions tenants have paid for (Admin only)' })
  list(@Query() query: CommissionListQueryDto) {
    return this.agents.listCommissions(query.status);
  }

  @Post(':id/paid')
  @StaffCan('money', { item: 'allocation', did: ({ name }) => `Recorded a commission as paid to ${name}` })
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Record that an agent was paid their commission (Admin only)' })
  markPaid(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MarkCommissionPaidDto,
    @CurrentUser() user: Users,
  ) {
    return this.agents.markCommissionPaid(id, user.id, dto);
  }
}

@ApiTags('Agents')
@Controller('agent-assignments')
export class AgentAssignmentsController {
  constructor(private readonly agents: AgentsService) {}

  @Get()
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'List assignments (Admin only)' })
  list(@Query() query: AssignmentListQueryDto) {
    return this.agents.listAssignments(query);
  }

  @Get('mine')
  @Roles([ROLE.LANDLORD])
  @ApiOperation({ summary: "The signed-in landlord's agents" })
  mine(@CurrentUser() user: Users) {
    return this.agents.listMyLandlordAssignments(user.id);
  }

  @Post()
  @StaffCan('agents', { item: 'landlord', param: 'landlordId', did: ({ name }) => `Gave ${name} an agent` })
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Assign a TuCasa agent to a landlord (Admin only)' })
  create(@Body() dto: CreateAssignmentDto, @CurrentUser() user: Users) {
    return this.agents.assignTucasaAgent(dto, user.id);
  }

  @Get('invites')
  @Roles([ROLE.TENANT, ROLE.AGENT])
  @ApiOperation({ summary: "Invitations waiting for the signed-in person's answer" })
  invites(@CurrentUser() user: Users) {
    return this.agents.listMyInvites(user);
  }

  @Get('invites/:id/preview')
  @AllowAnonymous()
  @ApiOperation({ summary: 'Who sent an invitation, before sign-in' })
  preview(@Param('id', ParseUUIDPipe) id: string) {
    return this.agents.previewInvite(id);
  }

  @Post('invite')
  @Roles([ROLE.LANDLORD])
  @ApiOperation({ summary: 'Invite your own agent by email (Landlord)' })
  invite(@Body() dto: InviteAgentDto, @CurrentUser() user: Users) {
    return this.agents.inviteAgent(user.id, dto);
  }

  @Patch(':id')
  @Roles([ROLE.LANDLORD])
  @ApiOperation({ summary: "Change an agent's permissions, properties or share (Landlord)" })
  updateMine(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateAssignmentDto,
    @CurrentUser() user: Users,
  ) {
    return this.agents.updateMyAssignment(id, user.id, dto);
  }

  @Post(':id/accept')
  @Roles([ROLE.TENANT, ROLE.AGENT])
  @ApiOperation({ summary: 'Accept an agent invitation' })
  accept(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.agents.acceptInvite(id, user);
  }

  @Post(':id/decline')
  @Roles([ROLE.TENANT, ROLE.AGENT])
  @ApiOperation({ summary: 'Decline an agent invitation' })
  decline(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.agents.declineInvite(id, user);
  }

  @Post(':id/end')
  @StaffCan('agents', { item: 'assignment', did: ({ name }) => `Ended an agent's work for ${name}` })
  @Roles([ROLE.ADMIN, ROLE.LANDLORD])
  @ApiOperation({ summary: 'End an assignment (Admin, or the landlord)' })
  end(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.agents.endAssignment(id, user);
  }
}

@ApiTags('Agents')
@Controller('agent-requests')
export class AgentRequestsController {
  constructor(private readonly agents: AgentsService) {}

  @Get()
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Caretaker requests (Admin only)' })
  list(@Query() query: AgentRequestListQueryDto) {
    return this.agents.listRequests(query.status);
  }

  @Get('mine')
  @Roles([ROLE.LANDLORD])
  @ApiOperation({ summary: "The signed-in landlord's caretaker requests" })
  mine(@CurrentUser() user: Users) {
    return this.agents.listMyRequests(user.id);
  }

  @Post()
  @Roles([ROLE.LANDLORD])
  @ApiOperation({ summary: 'Ask TuCasa for a caretaker (Landlord)' })
  create(@Body() dto: CreateAgentRequestDto, @CurrentUser() user: Users) {
    return this.agents.createRequest(user.id, dto);
  }

  @Post(':id/assign')
  @StaffCan('agents', { item: 'agent_request', did: ({ name }) => `Gave an agent to ${name}, who asked for one` })
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Answer a request with a TuCasa agent (Admin only)' })
  assign(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignRequestDto,
    @CurrentUser() user: Users,
  ) {
    return this.agents.assignRequest(id, dto.agentId, user.id, dto.permissions);
  }

  @Post(':id/decline')
  @StaffCan('agents', { item: 'agent_request', did: ({ name }) => `Turned down ${name}'s request for an agent`, why: 'reason' })
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Decline a request (Admin only)' })
  decline(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DeclineRequestDto,
    @CurrentUser() user: Users,
  ) {
    return this.agents.declineRequest(id, user.id, dto.reason);
  }

  @Post(':id/cancel')
  @Roles([ROLE.LANDLORD])
  @ApiOperation({ summary: 'Cancel your open request (Landlord)' })
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.agents.cancelMyRequest(id, user.id);
  }
}
