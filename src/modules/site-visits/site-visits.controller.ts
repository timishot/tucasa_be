import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { BookSiteVisitDto, CancelSiteVisitDto, SuggestSiteVisitDto } from '@/common/dto/site-visit.dto';
import { Role } from '@/common/enums/role.enum';
import { Users } from '@database/entities';
import { SiteVisitsService } from './site-visits.service';

/** TuCasa's visit to a new home, for its landlord and the agent who runs it. */
@ApiTags('Site visits')
@Controller('site-visits')
@Roles([Role.LANDLORD, Role.AGENT])
export class SiteVisitsController {
  constructor(private readonly visits: SiteVisitsService) {}

  @Get('mine')
  @ApiOperation({ summary: 'The newest visit of each of my homes, by home' })
  mine(@CurrentUser() user: Users) {
    return this.visits.mineAll(user);
  }

  @Get('home/:propertyId')
  @ApiOperation({ summary: 'The visit to one home, and the times still open' })
  home(@CurrentUser() user: Users, @Param('propertyId', ParseUUIDPipe) id: string) {
    return this.visits.forHome(user, id);
  }

  @Post('home/:propertyId')
  @ApiOperation({ summary: 'Book a visit, or change its time' })
  book(@CurrentUser() user: Users, @Param('propertyId', ParseUUIDPipe) id: string, @Body() dto: BookSiteVisitDto) {
    return this.visits.book(user, id, dto);
  }

  @Post('home/:propertyId/suggest')
  @ApiOperation({ summary: 'None of the open times work: suggest one' })
  suggest(@CurrentUser() user: Users, @Param('propertyId', ParseUUIDPipe) id: string, @Body() dto: SuggestSiteVisitDto) {
    return this.visits.suggest(user, id, dto);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelSiteVisitDto) {
    return this.visits.cancel(user, id, dto);
  }
}
