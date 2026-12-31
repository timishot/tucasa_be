import { Body, Controller, Delete, ForbiddenException, Get, Header, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AllowAnonymous, Roles } from '@thallesp/nestjs-better-auth';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { Role } from '@/common/enums/role.enum';
import { personName } from '@/common/utils/format';
import { Me } from '@/modules/staff/me.decorator';
import { AnyStaff, StaffCan } from '@/modules/staff/staff-can';
import { powersOf } from '@/modules/staff/staff-powers';
import { ActivityService } from './activity.service';
import { AreasService } from './areas.service';
import { ActivityQueryDto, EditAreaDto, EditStaffDto, InviteStaffDto, JoinStaffDto, MaintenanceDto, NoticeSettingsDto, OpenAreaDto, PutOffAreaDto, SaveZonesDto, SettlementDto, TurnOffDto, TurnOnDto } from './staff-team.dto';
import { StaffSettingsService } from './staff-settings.service';
import { StaffTeamService } from './staff-team.service';

/** Super admins manage everyone; the Head of ops manages Ops staff. The services check who may change whom. */
@ApiTags('Staff')
@Controller('staff')
@Roles([Role.ADMIN])
export class StaffTeamController {
  constructor(
    private readonly team: StaffTeamService,
    private readonly activity: ActivityService,
    private readonly areas: AreasService,
    private readonly settings: StaffSettingsService,
  ) {}

  @Get('team')
  @AnyStaff()
  list(@Me() me: StaffMember) {
    if (!powersOf(me).includes('ops_staff') && me.role !== 'read_only') throw new ForbiddenException("Your role can't see TuCasa's staff");
    return this.team.list(me);
  }

  @Get('team/:id')
  @AnyStaff()
  member(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.team.member(me, id);
  }

  @Post('team')
  @StaffCan('ops_staff')
  invite(@Me() me: StaffMember, @Body() dto: InviteStaffDto) {
    return this.team.invite(me, dto);
  }

  @Post('team/invites/:id/again')
  @HttpCode(200)
  @StaffCan('ops_staff')
  again(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.team.sendAgain(me, id);
  }

  @Delete('team/invites/:id')
  @StaffCan('ops_staff')
  cancelInvite(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.team.cancelInvite(me, id);
  }

  @Put('team/:id')
  @StaffCan('ops_staff')
  edit(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditStaffDto) {
    return this.team.edit(me, id, dto);
  }

  @Post('team/:id/off')
  @HttpCode(200)
  @StaffCan('ops_staff')
  turnOff(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TurnOffDto) {
    return this.team.turnOff(me, id, dto?.why);
  }

  @Post('team/:id/on')
  @HttpCode(200)
  @StaffCan('settings')
  turnOn(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TurnOnDto) {
    return this.team.turnOn(me, id, dto?.why);
  }

  @Put('zones')
  @StaffCan('settings')
  saveZones(@Me() me: StaffMember, @Body() dto: SaveZonesDto) {
    return this.team.saveZones(me, dto);
  }

  // ─── Joining, before they have an account ────────────────

  @Get('join/:token')
  @AnyStaff({ beforeTwoStep: true })
  @AllowAnonymous()
  openLink(@Param('token') token: string) {
    return this.team.openLink(token);
  }

  @Post('join')
  @AnyStaff({ beforeTwoStep: true })
  @HttpCode(200)
  @AllowAnonymous()
  join(@Body() dto: JoinStaffDto) {
    return this.team.join(dto);
  }

  // ─── Activity ────────────────────────────────────────────

  @Get('activity')
  @AnyStaff()
  log(@Me() me: StaffMember, @Query() q: ActivityQueryDto) {
    return this.activity.list(me, q);
  }

  @Get('activity/people')
  @AnyStaff()
  async people(@Me() me: StaffMember) {
    return (await this.activity.people(me)).map((m) => ({ userId: m.userId, name: personName(m.user) ?? 'Staff' }));
  }

  @Get('activity/export')
  @AnyStaff()
  @Header('Content-Type', 'text/csv; charset=utf-8')
  @Header('Content-Disposition', 'attachment; filename="tucasa-activity.csv"')
  export(@Me() me: StaffMember, @Query() q: ActivityQueryDto) {
    return this.activity.export(me, q);
  }

  // ─── TuCasa-wide settings ────────────────────────────────

  @Get('settings/notices')
  @StaffCan('settings')
  notices() {
    return this.settings.notices();
  }

  @Put('settings/notices')
  @StaffCan('settings')
  saveNotices(@Me() me: StaffMember, @Body() dto: NoticeSettingsDto) {
    return this.settings.saveNotices(me, dto);
  }

  /** The website asks this to know whether to show the maintenance page. */
  @Get('settings/maintenance')
  @AllowAnonymous()
  @Header('Cache-Control', 'no-store')
  maintenance() {
    return this.settings.maintenance();
  }

  @Put('settings/maintenance')
  @StaffCan('settings')
  setMaintenance(@Me() me: StaffMember, @Body() dto: MaintenanceDto) {
    return this.settings.setMaintenance(me, dto.on);
  }

  @Get('settings/settlement')
  @StaffCan('settings')
  settlement(@Me() me: StaffMember) {
    return this.settings.settlement(me);
  }

  @Post('settings/settlement')
  @StaffCan('settings')
  askSettlement(@Me() me: StaffMember, @Body() dto: SettlementDto) {
    return this.settings.askSettlement(me, dto);
  }

  // ─── Areas ───────────────────────────────────────────────

  @Get('areas')
  @AnyStaff()
  allAreas() {
    return this.areas.list();
  }

  @Post('areas')
  @StaffCan('settings')
  openArea(@Me() me: StaffMember, @Body() dto: OpenAreaDto) {
    return this.areas.open(me, dto);
  }

  @Post('areas/not-yet')
  @HttpCode(200)
  @StaffCan('settings')
  notYet(@Me() me: StaffMember, @Body() dto: PutOffAreaDto) {
    return this.areas.putOff(me, dto.name);
  }

  @Patch('areas/:id')
  @StaffCan('settings')
  editArea(@Me() me: StaffMember, @Param('id') id: string, @Body() dto: EditAreaDto) {
    return this.areas.edit(me, id, dto);
  }
}
