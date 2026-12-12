// modules/viewings/viewings.controller.ts
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users } from '@/database/entities';
import {
  AdminFlagDecisionDto,
  AdminFlagQueryDto,
  BookViewingDto,
  CheckInDto,
  HostCancelDto,
  ReportChargeDto,
  TenantAnswerDto,
  UpdateViewingFeeDto,
  UpdateViewingScheduleDto,
} from '@/common/dto/viewing.dto';
import { ViewingsService } from './viewings.service';

const HOSTS = [ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN];

@ApiTags('Viewings')
@Controller('viewings')
export class ViewingsController {
  constructor(private readonly viewings: ViewingsService) {}

  // Fee and times for a home
  @Get('settings/:propertyId')
  @Roles(HOSTS)
  @ApiOperation({ summary: "A home's viewing fee and times" })
  settings(@Param('propertyId', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.viewings.settingsView(user, id);
  }

  @Put('settings/:propertyId/fee')
  @Roles([ROLE.LANDLORD, ROLE.ADMIN])
  @ApiOperation({ summary: 'Landlord picks the viewing fee (once every 7 days)' })
  setFee(@Param('propertyId', ParseUUIDPipe) id: string, @Body() dto: UpdateViewingFeeDto, @CurrentUser() user: Users) {
    return this.viewings.setFee(user, id, dto);
  }

  @Put('settings/:propertyId/schedule')
  @Roles(HOSTS)
  @ApiOperation({ summary: 'Whoever shows the home sets the viewing times' })
  setSchedule(@Param('propertyId', ParseUUIDPipe) id: string, @Body() dto: UpdateViewingScheduleDto, @CurrentUser() user: Users) {
    return this.viewings.setSchedule(user, id, dto);
  }

  // Tenant
  @Get('times/:bookingId')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: 'Times an approved tenant can book' })
  times(@Param('bookingId', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.viewings.openTimes(user, id);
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
    return this.viewings.creditSummary(user.id);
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

  @Post(':id/report-charge')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: 'Tenant reports being asked for money at the viewing' })
  report(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReportChargeDto, @CurrentUser() user: Users) {
    return this.viewings.reportCharge(user, id, dto);
  }

  @Put(':id/not-for-me')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: 'Tenant withdraws after viewing' })
  notForMe(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.viewings.notForMe(user, id);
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

  @Put(':id/confirm')
  @Roles(HOSTS)
  confirm(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.viewings.confirm(user, id);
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
    return this.viewings.adminFlags(q.status);
  }

  @Put('admin/flags/:id')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Take a flagged home down, put it back, or keep it down and refund' })
  decide(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AdminFlagDecisionDto, @CurrentUser() user: Users) {
    return this.viewings.adminDecide(user, id, dto);
  }

  @Post('admin/sweep')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Close unconfirmed requests and settle unanswered ones' })
  sweep() {
    return this.viewings.sweep();
  }
}
