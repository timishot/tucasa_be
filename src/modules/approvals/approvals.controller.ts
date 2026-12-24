import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { IsBoolean, IsOptional, IsString, MaxLength } from 'class-validator';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { Role } from '@/common/enums/role.enum';
import { Me } from '@/modules/staff/me.decorator';
import { AnyStaff } from '@/modules/staff/staff-can';
import { ApprovalsService } from './approvals.service';

class DecideApprovalDto {
  @IsBoolean() yes: boolean;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

/** Who may decide what is in the service. */
@AnyStaff()
@ApiTags('Staff')
@Controller('staff/approvals')
@Roles([Role.ADMIN])
export class ApprovalsController {
  constructor(private readonly approvals: ApprovalsService) {}

  @Get()
  list(@Me() me: StaffMember) {
    return this.approvals.list(me);
  }

  @Get(':id')
  one(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.approvals.one(me, id);
  }

  @Post(':id/decide')
  @HttpCode(200)
  decide(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideApprovalDto) {
    return this.approvals.decide(me, id, dto.yes, dto.note?.trim() || null);
  }

  @Post(':id/take-back')
  @HttpCode(200)
  takeBack(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.approvals.takeBack(me, id);
  }
}
