import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { ListIdentityChecksDto, RejectIdentityCheckDto, UploadIdentityFileDto } from '@/common/dto/identity-check.dto';
import { Role as ROLE } from '@/common/enums/role.enum';
import { MAX_ID_FILE_BYTES, type UploadedDocument } from '@/common/utils/file-type';
import { Users } from '@/database/entities';
import { IdentityCheckService } from './identity-check.service';
import { StaffCan } from '@/modules/staff/staff-can';

@ApiTags('Identity check')
@Controller('identity-check')
export class IdentityCheckController {
  constructor(private readonly identity: IdentityCheckService) {}

  // TuCasa staff
  @Get('admin')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: "Tenants' ID checks, waiting ones by default" })
  list(@Query() q: ListIdentityChecksDto) {
    return this.identity.list(q);
  }

  @Get('admin/:userId')
  @StaffCan('identity', { item: 'user', param: 'userId', did: ({ name }) => `Opened ID photos for ${name}` })
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'One ID check, with short-lived links to the photos' })
  open(@Param('userId', ParseUUIDPipe) userId: string) {
    return this.identity.open(userId);
  }

  @Put('admin/:userId/approve')
  @StaffCan('identity', { item: 'user', param: 'userId', did: ({ name }) => `Approved ${name}'s identity check` })
  @Roles([ROLE.ADMIN])
  approve(@Param('userId', ParseUUIDPipe) userId: string, @CurrentUser() staff: Users) {
    return this.identity.approve(userId, staff.id);
  }

  @Put('admin/:userId/reject')
  @StaffCan('identity', { item: 'user', param: 'userId', did: ({ name }) => `Turned down ${name}'s identity check`, why: 'reason' })
  @Roles([ROLE.ADMIN])
  reject(@Param('userId', ParseUUIDPipe) userId: string, @Body() dto: RejectIdentityCheckDto, @CurrentUser() staff: Users) {
    return this.identity.reject(userId, staff.id, dto);
  }

  // The tenant, or an agent
  @Get()
  @Roles([ROLE.TENANT, ROLE.AGENT])
  @ApiOperation({ summary: 'Which of my three checks are done' })
  status(@CurrentUser() user: Users) {
    return this.identity.status(user.id);
  }

  @Post('files')
  @Roles([ROLE.TENANT, ROLE.AGENT])
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Add or replace a photo of my ID' })
  @UseInterceptors(FileInterceptor('document', { limits: { fileSize: MAX_ID_FILE_BYTES, files: 1 } }))
  addFile(@CurrentUser() user: Users, @Body() dto: UploadIdentityFileDto, @UploadedFile() file?: UploadedDocument) {
    return this.identity.addFile(user.id, dto.documentType, dto.side ?? 'front', file);
  }

  @Post('send')
  @Roles([ROLE.TENANT, ROLE.AGENT])
  @ApiOperation({ summary: 'Send my ID for checking' })
  send(@CurrentUser() user: Users) {
    return this.identity.send(user.id);
  }
}
