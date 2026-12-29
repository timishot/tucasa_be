import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Role } from '@/common/enums/role.enum';
import type { Users } from '@database/entities';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { Me } from '@/modules/staff/me.decorator';
import { AnyStaff, Sees, StaffCan } from '@/modules/staff/staff-can';
import { AgentDeskService } from './agent-desk.service';
import { AgentListService } from './agent-list.service';
import { AssignService } from './assign.service';
import { BookingListService } from './booking-list.service';
import { CalendarService } from './calendar.service';
import { ChecksService } from './checks.service';
import {
  AgentsDto, ApplicationsDto, BookingsDto, ChecksDto, CodeDto, DayDto, DecideReportDto, FlagCallDto, FlagsDto, GiveAgentDto, GiveToDto, HelpDto, HomesDto, LandlordsDto, LedgerDto, ListDto, MeetDto, MetDto, MonthDto, NoteDto, OverviewDto, PaymentsDto, PayoutsDto,
  ReplyDto, ReportsDto, SearchDto, SuspendDto, UsersDto,
} from './desk.dto';
import { FindService } from './find.service';
import { HelpService } from './help.service';
import { HomeListService } from './home-list.service';
import { HomePageService } from './home-page.service';
import { MoneyListService } from './money-list.service';
import { OverviewService } from './overview.service';
import { PeopleService } from './people.service';

/** What staff see. Every list keeps to the zones the person covers. */
@ApiTags('Staff')
@Controller('staff')
@Roles([Role.ADMIN])
export class DeskController {
  constructor(
    private readonly overview: OverviewService,
    private readonly finder: FindService,
    private readonly dates: CalendarService,
    private readonly bookings: BookingListService,
    private readonly people: PeopleService,
    private readonly homes: HomeListService,
    private readonly pages: HomePageService,
    private readonly agents: AgentListService,
    private readonly agentDesk: AgentDeskService,
    private readonly money: MoneyListService,
    private readonly checks: ChecksService,
    private readonly help: HelpService,
    private readonly give: AssignService,
  ) {}

  @Get('overview') @AnyStaff()
  home(@CurrentUser() user: Users, @Me() me: StaffMember, @Query() q: OverviewDto) {
    return this.overview.view(user, me, q.city);
  }

  @Get('search') @AnyStaff()
  search(@Me() me: StaffMember, @Query() q: SearchDto) {
    return this.finder.find(me, q.q);
  }

  @Get('calendar') @Sees('calendar')
  month(@Me() me: StaffMember, @Query() q: MonthDto) {
    return this.dates.month(me, q.month, q.city);
  }

  @Get('calendar/day') @Sees('calendar')
  day(@Me() me: StaffMember, @Query() q: DayDto) {
    return this.dates.day(me, q.day, q.city);
  }

  // ─── Bookings ────────────────────────────────────────────

  @Get('bookings') @Sees('bookings')
  bookingList(@Me() me: StaffMember, @Query() q: BookingsDto) {
    return this.bookings.list(me, q);
  }

  @Get('bookings/export') @Sees('bookings') @Header('Content-Type', 'text/csv; charset=utf-8')
  bookingFile(@Me() me: StaffMember, @Query() q: BookingsDto) {
    return this.bookings.export(me, q);
  }

  @Get('bookings/:id') @Sees('bookings', { item: 'booking' })
  booking(@Param('id', ParseUUIDPipe) id: string) {
    return this.bookings.one(id);
  }

  @Post('bookings/:id/notes') @StaffCan(['cancel_booking', 'support', 'money'], { item: 'booking' })
  note(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto) {
    return this.bookings.note(me, id, dto.text);
  }

  // ─── People ──────────────────────────────────────────────

  @Get('users') @Sees('users')
  userList(@Me() me: StaffMember, @Query() q: UsersDto) {
    return this.people.users(me, q);
  }

  @Get('users/export') @Sees('users') @Header('Content-Type', 'text/csv; charset=utf-8')
  userFile(@Me() me: StaffMember, @Query() q: UsersDto) {
    return this.people.exportUsers(me, q);
  }

  @Get('users/:id') @Sees('users', { item: 'user' })
  user(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.people.user(me, id);
  }

  @Get('users/:id/help') @StaffCan(['support', 'suspend'], { item: 'user' })
  userHelp(@Param('id', ParseUUIDPipe) id: string) {
    return this.people.helpOf(id);
  }

  @Post('users/:id/message') @StaffCan(['support', 'cancel_booking', 'suspend'], { item: 'user' })
  message(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto) {
    return this.people.message(me, id, dto.text);
  }

  @Post('users/:id/id-link') @StaffCan(['identity', 'support'], { item: 'user' })
  idLink(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.people.idLink(me, id);
  }

  @Post('users/:id/suspend') @StaffCan('suspend', { item: 'user' })
  suspend(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SuspendDto) {
    return this.people.suspend(me, id, dto.why);
  }

  @Post('users/:id/unsuspend') @StaffCan('suspend', { item: 'user' })
  unsuspend(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.people.lift(me, id);
  }

  @Post('users/:id/dont-suspend') @StaffCan('suspend', { item: 'user' })
  dontSuspend(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SuspendDto) {
    return this.people.dontSuspend(me, id, dto.why);
  }

  @Get('landlords') @Sees('landlords')
  landlordList(@Me() me: StaffMember, @Query() q: LandlordsDto) {
    return this.people.landlords(me, q);
  }

  @Get('landlords/export') @Sees('landlords') @Header('Content-Type', 'text/csv; charset=utf-8')
  landlordFile(@Me() me: StaffMember, @Query() q: LandlordsDto) {
    return this.people.exportLandlords(me, q);
  }

  @Get('landlords/:id') @Sees('landlords', { item: 'landlord' })
  landlord(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.people.landlord(me, id);
  }

  @Get('checks') @Sees('verifications')
  checkList(@Me() me: StaffMember, @Query() q: ChecksDto) {
    return this.checks.list(me, q);
  }

  // ─── Agents ──────────────────────────────────────────────

  @Get('agents') @Sees('agents')
  agentList(@Me() me: StaffMember, @Query() q: AgentsDto) {
    return this.agents.list(me, q);
  }

  @Get('agents/:id') @Sees('agents')
  agent(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.agents.one(me, id);
  }

  @Get('agent-applications') @Sees('applications')
  applications(@Me() me: StaffMember, @Query() q: ApplicationsDto) {
    return this.agents.applications(me, q);
  }

  @Get('agent-applications/:id') @Sees('applications')
  application(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.agentDesk.application(me, id);
  }

  @Get('agent-applications/:id/id-photo') @StaffCan(['agents', 'identity'])
  applicantId(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.agentDesk.idPhoto(me, id);
  }

  @Post('agent-applications/:id/meeting') @StaffCan('agents')
  meet(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MeetDto) {
    return this.agentDesk.meet(me, id, dto);
  }

  @Post('agent-applications/:id/met') @StaffCan('agents')
  met(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MetDto) {
    return this.agentDesk.met(me, id, dto);
  }

  // Ops meets people; City leads, the Head of ops and Super admins decide.
  @Post('agent-applications/:id/approve') @StaffCan('assign')
  approve(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.agentDesk.approve(me, id);
  }

  @Post('agent-applications/:id/reject') @StaffCan('assign')
  reject(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SuspendDto) {
    return this.agentDesk.reject(me, id, dto.why);
  }

  @Get('agent-codes') @Sees('codes')
  codes() {
    return this.agentDesk.codeList();
  }

  @Post('agent-codes') @StaffCan('assign')
  makeCode(@Me() me: StaffMember, @Body() dto: CodeDto) {
    return this.agentDesk.makeCode(me, dto);
  }

  @Post('agent-codes/:id/off') @StaffCan('assign')
  codeOff(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.agentDesk.codeOff(me, id);
  }

  @Post('landlords/:id/agent') @StaffCan('agents', { item: 'landlord', did: ({ name, body }) => (body.replaces ? `Changed ${name}'s agent` : `Gave ${name} an agent`) })
  giveAgent(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: GiveAgentDto) {
    return this.agentDesk.give(user, id, dto);
  }

  @Get('agent-requests') @Sees('requests')
  requests(@Me() me: StaffMember, @Query() q: ListDto) {
    return this.agents.requests(me, q);
  }

  // ─── Homes ───────────────────────────────────────────────

  @Get('properties') @Sees('properties')
  homeList(@Me() me: StaffMember, @Query() q: HomesDto) {
    return this.homes.list(me, q);
  }

  @Get('properties/export') @Sees('properties') @Header('Content-Type', 'text/csv; charset=utf-8')
  homeFile(@Me() me: StaffMember, @Query() q: HomesDto) {
    return this.homes.export(me, q);
  }

  @Get('properties/:id') @Sees('properties', { item: 'home' })
  homeOne(@CurrentUser() user: Users, @Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.pages.home(user, me, id);
  }

  // ─── Money ───────────────────────────────────────────────

  @Get('payments') @Sees('payments')
  payments(@Me() me: StaffMember, @Query() q: PaymentsDto) {
    return this.money.payments(me, q);
  }

  @Get('payments/export') @Sees('payments') @Header('Content-Type', 'text/csv; charset=utf-8')
  paymentFile(@Me() me: StaffMember, @Query() q: PaymentsDto) {
    return this.money.exportPayments(me, q);
  }

  @Post('payments/:id/remind') @StaffCan('money')
  remind(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.money.remind(me, id);
  }

  @Post('payouts/:id/ask-bank') @StaffCan('money')
  askForBank(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.money.askForBank(me, id);
  }

  @Get('payouts') @Sees('payouts')
  payouts(@Me() me: StaffMember, @Query() q: PayoutsDto) {
    return this.money.payouts(me, q);
  }

  @Get('payouts/export') @Sees('payouts') @Header('Content-Type', 'text/csv; charset=utf-8')
  payoutFile(@Me() me: StaffMember, @Query() q: PayoutsDto) {
    return this.money.exportPayouts(me, q);
  }

  @Get('commissions') @Sees('commissions')
  commissions(@Me() me: StaffMember, @Query() q: PayoutsDto) {
    return this.money.commissions(me, q);
  }

  @Get('commissions/export') @Sees('commissions') @Header('Content-Type', 'text/csv; charset=utf-8')
  commissionFile(@Me() me: StaffMember, @Query() q: PayoutsDto) {
    return this.money.exportCommissions(me, q);
  }

  @Get('ledger') @Sees('ledger')
  ledger(@Query() q: LedgerDto) {
    return this.money.ledger(q);
  }

  @Get('ledger/export') @Sees('ledger') @Header('Content-Type', 'text/csv; charset=utf-8')
  ledgerFile(@Me() me: StaffMember, @Query() q: LedgerDto) {
    return this.money.exportLedger(me, q);
  }

  // ─── Help and reports ────────────────────────────────────

  @Get('help') @StaffCan('support')
  helpList(@Me() me: StaffMember, @Query() q: HelpDto) {
    return this.help.list(me, q);
  }

  @Get('help/:id') @StaffCan('support')
  helpOne(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.help.one(me, id);
  }

  @Post('help/:id/replies') @StaffCan('support')
  reply(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReplyDto) {
    return this.help.reply(me, id, dto.text);
  }

  @Post('help/:id/hand') @StaffCan('support')
  handHelp(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: NoteDto) {
    return this.help.hand(me, id, dto.text);
  }

  @Post('help/:id/solve') @StaffCan('support')
  solve(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.help.solve(me, id, true);
  }

  @Post('help/:id/reopen') @StaffCan('support')
  reopen(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.help.solve(me, id, false);
  }

  @Get('reports') @StaffCan('support')
  reportList(@Me() me: StaffMember, @Query() q: ReportsDto) {
    return this.help.reports(me, q);
  }

  @Get('reports/:id') @StaffCan('support')
  report(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.help.reportOne(me, id);
  }

  @Post('reports/:id/decide') @StaffCan('support')
  decide(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideReportDto) {
    return this.help.decide(me, id, dto);
  }

  // ─── Handing out flagged homes ───────────────────────────

  @Get('flags') @Sees('flags')
  flags(@Me() me: StaffMember, @Query() q: FlagsDto) {
    return this.give.flags(me, q);
  }

  @Get('flags/:id') @Sees('flags', { item: 'flag' })
  flagOne(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.pages.flag(me, id);
  }

  @Get('flags/:id/people') @StaffCan('assign', { item: 'flag' })
  whoCan(@Param('id', ParseUUIDPipe) id: string) {
    return this.give.people(id);
  }

  @Put('flags/:id/person') @StaffCan('assign', { item: 'flag' })
  assign(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: GiveToDto) {
    return this.give.give(me, id, dto.staffId);
  }

  @Post('flags/:id/call') @StaffCan('flags', { item: 'flag' })
  call(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: FlagCallDto) {
    return this.give.call(me, id, dto);
  }
}
