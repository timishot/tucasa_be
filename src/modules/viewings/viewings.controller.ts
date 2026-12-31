// modules/viewings/viewings.controller.ts
import { MyZones } from '@/modules/staff/me.decorator';
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users } from '@/database/entities';
import {
  AdminFlagDecisionDto,
  AdminFlagQueryDto,
  FlagAnswerDto,
  BlockDaysDto,
  BookViewingDto,
  CheckInDto,
  DecideMissDto,
  HostAnswerDto,
  HostCancelDto, NotForMeDto,
  HostMissedDto,
  MissedVisitDto,
  PausedQueryDto,
  PickTimeDto,
  ReportChargeDto,
  ReportDetailsDto,
  ReportStepDto,
  SettleMissedVisitDto,
  SuggestTimeDto,
  TenantAnswerDto,
  UpdateViewingFeeDto,
  UpdateViewingScheduleDto,
  LiftPauseDto,
} from '@/common/dto/viewing.dto';
import { ChargeReportsService } from './charge-reports.service';
import { MissedVisitsService } from './missed-visits.service';
import { ViewingMoneyService } from './viewing-money.service';
import { ViewingFlagsService } from './viewing-flags.service';
import { ViewingTimesService } from './viewing-times.service';
import { ViewingSettingsService } from './viewing-settings.service';
import { ViewingsService } from './viewings.service';
import { StaffCan, Sees } from '@/modules/staff/staff-can';

const HOSTS = [ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN];

@ApiTags('Viewings')
@Controller('viewings')
export class ViewingsController {
  constructor(
    private readonly viewings: ViewingsService,
    private readonly reports: ChargeReportsService,
    private readonly missedByHost: MissedVisitsService,
    private readonly homeSettings: ViewingSettingsService,
    private readonly homeTimes: ViewingTimesService,
    private readonly flagged: ViewingFlagsService,
    private readonly money: ViewingMoneyService,
  ) {}

  // Fee and times for a home
  @Get('settings/:propertyId')
  @Roles(HOSTS)
  @Sees('properties', { item: 'home', param: 'propertyId' })
  @ApiOperation({ summary: "A home's viewing fee and times" })
  settings(@Param('propertyId', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.homeSettings.settingsView(user, id);
  }

  @Put('settings/:propertyId/fee')
  @Roles(HOSTS)
  @StaffCan('home_checks', { item: 'home', param: 'propertyId', did: ({ name }) => `Changed the inspection fee of ${name}`, oncePerHour: true })
  @ApiOperation({ summary: 'Landlord picks the viewing fee (once every 7 days)' })
  setFee(@Param('propertyId', ParseUUIDPipe) id: string, @Body() dto: UpdateViewingFeeDto, @CurrentUser() user: Users) {
    return this.homeSettings.setFee(user, id, dto);
  }

  @Put('settings/:propertyId/schedule')
  @Roles(HOSTS)
  @ApiOperation({ summary: 'Whoever shows the home sets the viewing times' })
  setSchedule(@Param('propertyId', ParseUUIDPipe) id: string, @Body() dto: UpdateViewingScheduleDto, @CurrentUser() user: Users) {
    return this.homeSettings.setSchedule(user, id, dto);
  }

  @Post('settings/:propertyId/block')
  @Roles(HOSTS)
  @ApiOperation({ summary: 'Block days at a home and move the inspections booked on them' })
  block(@Param('propertyId', ParseUUIDPipe) id: string, @Body() dto: BlockDaysDto, @CurrentUser() user: Users) {
    return this.homeSettings.blockDays(user, id, dto);
  }

  @Post('settings/:propertyId/unblock')
  @Roles(HOSTS)
  @ApiOperation({ summary: 'Open blocked days again' })
  unblock(@Param('propertyId', ParseUUIDPipe) id: string, @Body() dto: BlockDaysDto, @CurrentUser() user: Users) {
    return this.homeSettings.unblockDays(user, id, dto);
  }

  @Post('settings/:propertyId/flag/answer')
  @Roles(HOSTS)
  @ApiOperation({ summary: 'Tell TuCasa what happened at a flagged home, or ask us to look again' })
  answerFlag(@Param('propertyId', ParseUUIDPipe) id: string, @Body() dto: FlagAnswerDto, @CurrentUser() user: Users) {
    return this.homeSettings.answerFlag(user, id, dto.text);
  }

  // Tenant
  @Get('times/:bookingId')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: 'Times an approved tenant can book' })
  times(@Param('bookingId', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.homeTimes.openTimes(user, id);
  }

  @Post()
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: 'Book a viewing; returns the Paystack link for a paid one' })
  book(@Body() dto: BookViewingDto, @CurrentUser() user: Users) {
    return this.viewings.book(user, dto);
  }

  @Post('verify/:reference')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: 'Check a viewing payment after Paystack sends the tenant back' })
  verify(@Param('reference') reference: string) {
    return this.viewings.confirmPayment(reference);
  }

  @Get('credit')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: 'Viewing fees that can still come off a service fee' })
  credit(@CurrentUser() user: Users) {
    return this.money.creditSummary(user.id);
  }

  @Get('mine')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: "The tenant's viewings, with check-in codes" })
  mine(@CurrentUser() user: Users) {
    return this.viewings.mine(user);
  }

  @Put(':id/cancel')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: 'Tenant cancels (full refund up to 12 hours before)' })
  tenantCancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.viewings.tenantCancel(user, id);
  }

  @Put(':id/answer')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: 'Tenant says whether they saw the home' })
  answer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: TenantAnswerDto, @CurrentUser() user: Users) {
    return this.viewings.tenantAnswer(user, id, dto);
  }

  @Put(':id/missed')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: 'Tenant marked as not coming says whether they were there' })
  missed(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MissedVisitDto, @CurrentUser() user: Users) {
    return this.viewings.answerMissed(user, id, dto);
  }

  @Put(':id/host-missed')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: "Tenant says the landlord or agent didn't come; the fee goes back straight away" })
  hostDidntCome(@Param('id', ParseUUIDPipe) id: string, @Body() dto: HostMissedDto, @CurrentUser() user: Users) {
    return this.viewings.hostDidntCome(user, id, dto.note);
  }

  @Put(':id/accept-time')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: "Tenant accepts the host's new time, which books it" })
  acceptTime(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PickTimeDto, @CurrentUser() user: Users) {
    return this.viewings.acceptTime(user, id, dto);
  }

  @Put(':id/pick-time')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: 'Tenant asks for a different time instead of the one suggested, without paying again' })
  pickTime(@Param('id', ParseUUIDPipe) id: string, @Body() dto: PickTimeDto, @CurrentUser() user: Users) {
    return this.viewings.pickAnotherTime(user, id, dto);
  }

  @Get(':id/report')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: "The tenant's extra-charge report and where it's at" })
  report(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.reports.mine(user, id);
  }

  @Post(':id/report')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: 'Tenant reports being asked for money at the viewing' })
  sendReport(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReportChargeDto, @CurrentUser() user: Users) {
    return this.reports.send(user, id, dto);
  }

  @Post(':id/report/details')
  @Roles([ROLE.TENANT])
  addDetails(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReportDetailsDto, @CurrentUser() user: Users) {
    return this.reports.addDetails(user, id, dto.text);
  }

  @Put(':id/not-for-me')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: 'Tenant withdraws after viewing' })
  notForMe(@Param('id', ParseUUIDPipe) id: string, @Body() dto: NotForMeDto, @CurrentUser() user: Users) {
    return this.viewings.notForMe(user, id, dto.reason);
  }

  // Host (agent or landlord who shows the home)
  @Get('hosting')
  @Roles([ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Viewings the signed-in user shows' })
  hosting(@CurrentUser() user: Users) {
    return this.viewings.hosting(user);
  }

  @Get('landlord')
  @Roles([ROLE.LANDLORD])
  @ApiOperation({ summary: "All viewings on the landlord's homes (read-only where an agent shows them)" })
  landlord(@CurrentUser() user: Users) {
    return this.viewings.forLandlord(user);
  }

  @Get('hosting/missed')
  @Roles([ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Visits the signed-in user is said to have missed, and whether tenants can book them' })
  standing(@CurrentUser() user: Users) {
    return this.missedByHost.standing(user.id);
  }

  @Put(':id/host-answer')
  @Roles([ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: "Host's side when a tenant says they didn't come" })
  hostAnswer(@Param('id', ParseUUIDPipe) id: string, @Body() dto: HostAnswerDto, @CurrentUser() user: Users) {
    return this.missedByHost.answer(user, id, dto);
  }

  @Put(':id/confirm')
  @Roles(HOSTS)
  confirm(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.viewings.confirm(user, id);
  }

  @Get(':id/times')
  @Roles(HOSTS)
  @ApiOperation({ summary: 'Other times the host can suggest' })
  timesToSuggest(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.viewings.timesToSuggest(user, id);
  }

  @Put(':id/suggest-time')
  @Roles(HOSTS)
  @ApiOperation({ summary: "Host can't do the time asked for and suggests another" })
  suggestTime(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SuggestTimeDto, @CurrentUser() user: Users) {
    return this.viewings.suggestTime(user, id, dto);
  }

  @Put(':id/check-in')
  @Roles(HOSTS)
  @ApiOperation({ summary: "Host enters the tenant's 4-digit code" })
  checkIn(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CheckInDto, @CurrentUser() user: Users) {
    return this.viewings.checkIn(user, id, dto);
  }

  @Put(':id/done-without-code')
  @Roles(HOSTS)
  doneWithoutCode(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.viewings.doneWithoutCode(user, id);
  }

  @Put(':id/no-show')
  @Roles(HOSTS)
  noShow(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.viewings.noShow(user, id);
  }

  @Put(':id/host-cancel')
  @Roles(HOSTS)
  hostCancel(@Param('id', ParseUUIDPipe) id: string, @Body() dto: HostCancelDto, @CurrentUser() user: Users) {
    return this.viewings.hostCancel(user, id, dto.reason);
  }

  @Get(':id/tenant-identity')
  @Roles(HOSTS)
  @ApiOperation({ summary: "Tenant's name and photo, for a host without the code" })
  identity(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.viewings.tenantIdentity(user, id);
  }

  // Admin
  @Get('admin/flags')
  @Roles([ROLE.ADMIN])
  flags(@Query() q: AdminFlagQueryDto) {
    return this.flagged.adminFlags(q.status);
  }

  @Get('admin/flags/:id')
  @Sees('flags', { item: 'flag' })
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'One flagged home: its reports, inspections and who to call' })
  flaggedHome(@Param('id', ParseUUIDPipe) id: string) {
    return this.reports.flaggedHome(id);
  }

  @Put('admin/reports/:id')
  @StaffCan('flags', { item: 'charge_report', did: ({ name }) => `Added a note to the flag on ${name}`, why: 'note' })
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Note a call on an extra-charge report, or decide it' })
  reportStep(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReportStepDto, @CurrentUser() user: Users) {
    return this.reports.step(user, id, dto);
  }

  @Get('admin/missed')
  @Sees('missed')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Visits marked as missed where the tenant says they were there' })
  missedVisits(@MyZones() zones: string[] | null) {
    return this.viewings.adminMissed(zones);
  }

  @Put('admin/missed/:id')
  @StaffCan('support', { item: 'inspection', did: ({ name, body }) => `${body.refund ? 'Refunded' : 'Kept the fee for'} a missed inspection at ${name}` })
  @Roles([ROLE.ADMIN])
  settleMissed(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SettleMissedVisitDto, @CurrentUser() user: Users) {
    return this.viewings.settleMissed(user, id, dto.refund);
  }

  @Get('admin/host-missed')
  @Sees('missed')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: "Visits a tenant says didn't happen, where the landlord or agent says they were there" })
  hostMissed(@MyZones() zones: string[] | null) {
    return this.missedByHost.disputes(zones);
  }

  @Get('admin/host-missed/:id')
  @Sees('missed', { item: 'missed' })
  @Roles([ROLE.ADMIN])
  hostMissedOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.missedByHost.dispute(id);
  }

  @Put('admin/host-missed/:id')
  @StaffCan('support', { item: 'missed', did: ({ name, body }) => `${body.keep ? 'Kept' : 'Removed'} a missed visit at ${name}` })
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Keep it as a missed visit, or remove it' })
  decideMiss(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideMissDto, @CurrentUser() user: Users) {
    return this.missedByHost.decide(user, id, dto.keep);
  }

  @Get('admin/paused')
  @Sees(['missed', 'landlords', 'agents'])
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: "Landlords and agents tenants can't book visits with" })
  paused(@Query() q: PausedQueryDto, @MyZones() zones: string[] | null) {
    return this.missedByHost.paused(q.hostUserId, zones);
  }

  @Put('admin/paused/:id/lift')
  // Only leads lift a pause; other Ops can see it.
  @StaffCan('assign', { item: 'pause', did: ({ name }) => `Let tenants book visits with ${name} again`, why: 'why' })
  @Roles([ROLE.ADMIN])
  liftPause(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: Users, @Body() _why: LiftPauseDto) {
    return this.missedByHost.lift(user, id);
  }

  @Put('admin/flags/:id')
  @StaffCan('flags', { item: 'flag', did: ({ name, body }) => `${{ take_down: 'Took down', restore: 'Put back live', keep_down: 'Kept down' }[body.action as string] ?? 'Decided on'} ${name}`, why: 'note' })
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Take a flagged home down, put it back, or keep it down and refund' })
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AdminFlagDecisionDto, @CurrentUser() user: Users) {
    return this.flagged.adminDecide(user, id, dto);
  }

  @Post('admin/sweep')
  @StaffCan('settings')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Close unconfirmed requests and settle unanswered ones' })
  sweep() {
    return this.viewings.sweep();
  }
}
