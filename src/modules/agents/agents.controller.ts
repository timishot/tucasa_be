// modules/agents/agents.controller.ts
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users } from '@/database/entities';
import {
  AgentListQueryDto,
  AgentRequestListQueryDto,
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
import { AgentsService } from './agents.service';

@ApiTags('Agents')
@Controller('agents')
export class AgentsController {
  constructor(private readonly agents: AgentsService) {}

  @Get()
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'List agents (Admin only)' })
  list(@Query() query: AgentListQueryDto) {
    return this.agents.listAgents(query);
  }

  @Post()
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Make an existing account a TuCasa agent (Admin only)' })
  create(@Body() dto: CreateTucasaAgentDto, @CurrentUser() user: Users) {
    return this.agents.createTucasaAgent(dto, user.id);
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
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Update or suspend an agent (Admin only)' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateAgentDto) {
    return this.agents.updateAgent(id, dto);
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
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Assign a TuCasa agent to a landlord (Admin only)' })
  create(@Body() dto: CreateAssignmentDto, @CurrentUser() user: Users) {
    return this.agents.assignTucasaAgent(dto, user.id);
  }

  @Get('invites')
  @Roles([ROLE.TENANT, ROLE.AGENT])
  @ApiOperation({ summary: "Invitations waiting for the signed-in person's answer" })
  invites(@CurrentUser() user: Users) {
    return this.agents.listMyInvites(user.id);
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
    return this.agents.declineInvite(id, user.id);
  }

  @Post(':id/end')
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
