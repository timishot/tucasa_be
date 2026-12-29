import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, UseInterceptors } from '@nestjs/common';
import { HomeAnswers } from '@/common/interceptors/home-answers.interceptor';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AgentChangeDto, AnswerChangeDto, AnswerListingAskDto, ChangeBeforeYesDto, DontListDto, DuplicateDto, ListForMeDto, SendBackDto, StartHomeDto } from '@/common/dto/listing-flow.dto';
import { Role } from '@/common/enums/role.enum';
import { OwnsProperty } from '@/common/guards/property-owner.guard';
import { Users } from '@database/entities';
import { AnyStaff } from '@/modules/staff/staff-can';
import { ListForMeService } from './list-for-me.service';
import { ListingFlowService } from './listing-flow.service';

/** Who a home goes to next. Who may do what is decided in the service. */
@ApiTags('Listing a home')
@UseInterceptors(HomeAnswers)
@Controller('listings')
export class ListingFlowController {
  constructor(
    private readonly flow: ListingFlowService,
    private readonly forMe: ListForMeService,
  ) {}

  // ─── The agent ───────────────────────────────────────────

  @Post('for/:landlordId')
  @Roles([Role.AGENT])
  @ApiOperation({ summary: 'Start a home for a landlord' })
  start(@CurrentUser() user: Users, @Param('landlordId', ParseUUIDPipe) landlordId: string, @Body() dto: StartHomeDto) {
    return this.flow.startFor(landlordId, user, dto);
  }

  @Post(':id/withdraw')
  @HttpCode(200)
  @Roles([Role.AGENT])
  withdraw(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.flow.withdraw(id, user.id);
  }

  @Post(':id/change')
  @HttpCode(200)
  @Roles([Role.AGENT])
  @ApiOperation({ summary: 'Change a home that is already live' })
  change(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AgentChangeDto) {
    return this.flow.askToChange(id, user.id, dto);
  }

  @Post('ask/:assignmentId')
  @HttpCode(200)
  @Roles([Role.AGENT])
  @ApiOperation({ summary: 'Ask a landlord to let me list homes' })
  ask(@CurrentUser() user: Users, @Param('assignmentId', ParseUUIDPipe) id: string) {
    return this.flow.askToList(id, user);
  }

  // ─── The landlord ────────────────────────────────────────

  @Post('ask/:assignmentId/answer')
  @HttpCode(200)
  @Roles([Role.LANDLORD])
  answerAsk(@CurrentUser() user: Users, @Param('assignmentId', ParseUUIDPipe) id: string, @Body() dto: AnswerListingAskDto) {
    return this.flow.answerAsk(id, user, dto.yes, dto.checksListings ?? true);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @Roles([Role.LANDLORD])
  approve(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.flow.approve(id, user.id);
  }

  @Post(':id/send-back')
  @HttpCode(200)
  @Roles([Role.LANDLORD])
  sendBack(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SendBackDto) {
    return this.flow.sendBack(id, user.id, dto);
  }

  @Post(':id/dont-list')
  @HttpCode(200)
  @Roles([Role.LANDLORD])
  dontList(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DontListDto) {
    return this.flow.dontList(id, user.id, dto.note);
  }

  @Post(':id/pull-back')
  @HttpCode(200)
  @Roles([Role.LANDLORD])
  pullBack(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.flow.pullBack(id, user.id);
  }

  @Post(':id/take-over')
  @HttpCode(200)
  @Roles([Role.LANDLORD])
  takeOver(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.flow.takeOver(id, user.id);
  }

  @Post(':id/change/answer')
  @HttpCode(200)
  @Roles([Role.LANDLORD])
  answerChange(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AnswerChangeDto) {
    return this.flow.answerChange(id, user.id, dto.yes, dto.note);
  }

  @Delete(':id/new-pin')
  @Roles([Role.LANDLORD])
  @OwnsProperty('property', 'id')
  @ApiOperation({ summary: 'Keep the old pin' })
  cancelPin(@Param('id', ParseUUIDPipe) id: string) {
    return this.flow.cancelPin(id);
  }

  @Delete(':id/new-address')
  @Roles([Role.LANDLORD])
  @OwnsProperty('property', 'id')
  @ApiOperation({ summary: 'Keep the old address' })
  cancelAddress(@Param('id', ParseUUIDPipe) id: string) {
    return this.flow.cancelAddress(id);
  }

  // ─── TuCasa lists it for them ────────────────────────────

  @Post('for-me')
  @Roles([Role.LANDLORD])
  @ApiOperation({ summary: 'Ask TuCasa to come and list a home' })
  listForMe(@CurrentUser() user: Users, @Body() dto: ListForMeDto) {
    return this.forMe.ask(user, dto);
  }

  @Post(':id/do-it-myself')
  @HttpCode(200)
  @Roles([Role.LANDLORD])
  doItMyself(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.forMe.doItMyself(id, user.id);
  }

  @Post(':id/yes')
  @HttpCode(200)
  @Roles([Role.LANDLORD])
  @ApiOperation({ summary: 'Put a home TuCasa filled in live' })
  yes(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.forMe.yesOnSite(id, user.id);
  }

  @Post(':id/change-first')
  @HttpCode(200)
  @Roles([Role.LANDLORD])
  changeFirst(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ChangeBeforeYesDto) {
    return this.forMe.changeFirst(id, user.id, dto.note);
  }

  // ─── Either ──────────────────────────────────────────────

  // Someone setting up as a landlord is still a tenant.
  // Ops fill in homes with their landlords.
  @Get('areas')
  @AnyStaff()
  @Roles([Role.TENANT, Role.LANDLORD, Role.AGENT, Role.ADMIN])
  @ApiOperation({ summary: 'Where homes can be listed now' })
  areas() {
    return this.flow.areas();
  }

  @Post(':id/duplicate')
  @Roles([Role.LANDLORD, Role.AGENT])
  @ApiOperation({ summary: 'A new draft with everything but the photos' })
  duplicate(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DuplicateDto) {
    return this.flow.duplicate(id, user, dto);
  }
}
