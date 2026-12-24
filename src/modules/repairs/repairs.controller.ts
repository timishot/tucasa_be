import { MyZones } from '@/modules/staff/me.decorator';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UploadedFiles, UseInterceptors, applyDecorators } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { RepairCallDto, RepairFixedDto, RepairNoteDto, RepairReplyDto, ReportRepairDto } from '@/common/dto/repair.dto';
import { Role as ROLE } from '@/common/enums/role.enum';
import { MAX_ID_FILE_BYTES, type UploadedDocument } from '@/common/utils/file-type';
import { Users } from '@/database/entities';
import { MAX_REPAIR_PHOTOS, RepairsService } from './repairs.service';
import { StaffCan, Sees } from '@/modules/staff/staff-can';

const WithPhotos = () =>
  applyDecorators(
    ApiConsumes('multipart/form-data'),
    UseInterceptors(FilesInterceptor('photos', MAX_REPAIR_PHOTOS, { limits: { fileSize: MAX_ID_FILE_BYTES } })),
  );

/** Who may see or change a repair is decided in the service: the tenant, whoever answers for the home, its landlord and staff. */
@ApiTags('Repairs')
@Controller('repairs')
export class RepairsController {
  constructor(private readonly repairs: RepairsService) {}

  @Get('mine')
  @ApiOperation({ summary: 'The homes I live in and the repairs I reported' })
  mine(@CurrentUser() user: Users) {
    return this.repairs.mine(user);
  }

  @Get('to-answer')
  @Roles([ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Repairs in the homes I own or look after' })
  toAnswer(@CurrentUser() user: Users) {
    return this.repairs.toAnswer(user);
  }

  @Get('ops')
  @Sees('repairs')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Urgent repairs TuCasa has to call about' })
  forOps(@MyZones() zones: string[] | null) {
    return this.repairs.forOps(zones);
  }

  @Get(':id')
  @Sees('repairs', { item: 'repair' })
  open(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.repairs.open(user, id);
  }

  @Post()
  @WithPhotos()
  @ApiOperation({ summary: 'Report a repair in the home I live in' })
  report(@CurrentUser() user: Users, @Body() dto: ReportRepairDto, @UploadedFiles() photos?: UploadedDocument[]) {
    return this.repairs.report(user, dto, photos);
  }

  @Post(':id/urgent')
  @HttpCode(200)
  makeUrgent(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RepairNoteDto) {
    return this.repairs.makeUrgent(user, id, dto.note);
  }

  @Post(':id/confirm')
  @HttpCode(200)
  @ApiOperation({ summary: "Tenant: yes, it's fixed" })
  confirm(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.repairs.confirm(user, id);
  }

  @Post(':id/reopen')
  @HttpCode(200)
  @WithPhotos()
  @ApiOperation({ summary: "Tenant: it's still not fixed, or broken again" })
  reopen(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RepairNoteDto, @UploadedFiles() photos?: UploadedDocument[]) {
    return this.repairs.reopen(user, id, dto.note, photos);
  }

  @Post(':id/reply')
  @HttpCode(200)
  reply(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RepairReplyDto) {
    return this.repairs.reply(user, id, dto);
  }

  @Post(':id/fixed')
  @HttpCode(200)
  @WithPhotos()
  markFixed(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RepairFixedDto, @UploadedFiles() photos?: UploadedDocument[]) {
    return this.repairs.markFixed(user, id, dto.note, photos);
  }

  @Post(':id/calls')
  @StaffCan('home_checks', { item: 'repair', did: ({ name }) => `Called about a repair at ${name}`, why: 'note' })
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Staff: what was said on a call, and the new date if there is one' })
  recordCall(@CurrentUser() staff: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RepairCallDto) {
    return this.repairs.recordCall(staff, id, dto);
  }
}
