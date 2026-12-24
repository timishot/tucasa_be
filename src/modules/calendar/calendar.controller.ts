import { Body, Controller, Delete, Get, Header, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AllowAnonymous, Roles } from '@thallesp/nestjs-better-auth';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { CalendarSettingsDto } from '@/common/dto/calendar.dto';
import { Role as ROLE } from '@/common/enums/role.enum';
import { Users } from '@/database/entities';
import { CalendarService } from './calendar.service';

@ApiTags('Calendar')
@Controller('calendar')
export class CalendarController {
  constructor(private readonly calendar: CalendarService) {}

  @Get('settings')
  @Roles([ROLE.LANDLORD])
  @ApiOperation({ summary: "A landlord's calendar settings" })
  settings(@CurrentUser() user: Users) {
    return this.calendar.settings(user.id);
  }

  @Put('settings')
  @Roles([ROLE.LANDLORD])
  save(@CurrentUser() user: Users, @Body() dto: CalendarSettingsDto) {
    return this.calendar.save(user.id, dto);
  }

  @Post('feed')
  @Roles([ROLE.LANDLORD])
  @ApiOperation({ summary: 'Make a secret calendar address that Google Calendar can follow' })
  connect(@CurrentUser() user: Users) {
    return this.calendar.connect(user.id);
  }

  @Delete('feed')
  @Roles([ROLE.LANDLORD])
  disconnect(@CurrentUser() user: Users) {
    return this.calendar.disconnect(user.id);
  }

  @Get('homes/:propertyId/move-in')
  @ApiOperation({ summary: 'The days a tenant can pick to move in' })
  moveIn(@Param('propertyId', ParseUUIDPipe) id: string) {
    return this.calendar.moveInLimits(id);
  }

  @Get('feed/:token.ics')
  @AllowAnonymous()
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header('Cache-Control', 'private, max-age=900')
  @ApiOperation({ summary: 'The calendar itself, for whoever has its secret address' })
  feed(@Param('token') token: string) {
    return this.calendar.feed(token);
  }
}
