import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Role } from '@/common/enums/role.enum';
import { Users } from '@database/entities';
import { StaffMember } from '@entities/staff/staff-member.entity';
import { Me, MyZones } from '@/modules/staff/me.decorator';
import { Sees, StaffCan } from '@/modules/staff/staff-can';
import { LivingDeskService } from './living-desk.service';

class LivingCallDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(3, 2000, { message: 'Write down what they said' })
  note: string;
}

/** Support: answers about a home that don't match. The service writes the log. */
@Controller('staff/living/mismatches')
@Roles([Role.ADMIN])
export class LivingDeskController {
  constructor(private readonly desk: LivingDeskService) {}

  @Get()
  @Sees('reviews')
  list(@MyZones() zones: string[] | null, @Query('status') status?: string) {
    return this.desk.list(status === 'closed', zones);
  }

  @Get(':id')
  @Sees('reviews', { item: 'living' })
  one(@Param('id', ParseUUIDPipe) id: string) {
    return this.desk.one(id);
  }

  @Post(':id/ask')
  @HttpCode(200)
  @StaffCan('support', { item: 'living' })
  ask(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.desk.ask(me, id);
  }

  @Post(':id/visit')
  @HttpCode(200)
  @StaffCan('support', { item: 'living' })
  visit(@CurrentUser() user: Users, @Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.desk.visit(user, me, id);
  }

  @Post(':id/keep')
  @HttpCode(200)
  @StaffCan('support', { item: 'living' })
  keep(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.desk.keep(me, id);
  }

  @Post(':id/call')
  @HttpCode(200)
  @StaffCan('support', { item: 'living' })
  call(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: LivingCallDto) {
    return this.desk.call(me, id, dto.note);
  }
}
