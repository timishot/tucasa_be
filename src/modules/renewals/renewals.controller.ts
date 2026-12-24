import { MyZones } from '@/modules/staff/me.decorator';
import { Sees } from '@/modules/staff/staff-can';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AnswerPriceDto, AskPriceDto, NotRenewingDto, OfferYearDto, PayRenewalDto } from '@/common/dto/renewal.dto';
import { Role as ROLE } from '@/common/enums/role.enum';
import { Users } from '@/database/entities';
import { RenewalsService } from './renewals.service';

/** Who may see or change one is decided in the service: the tenant, the landlord, the home's agent (to look) and staff. */
@ApiTags('Renewals')
@Controller('renewals')
export class RenewalsController {
  constructor(private readonly renewals: RenewalsService) {}

  @Get()
  @ApiOperation({ summary: 'Where each home I live in, own or look after stands on another year' })
  mine(@CurrentUser() user: Users) {
    return this.renewals.mine(user);
  }

  @Get('ops')
  @Sees('renewals')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Years ending within 30 days with nothing settled' })
  forOps(@MyZones() zones: string[] | null) {
    return this.renewals.forOps(zones);
  }

  @Get(':bookingId')
  @Sees('renewals', { item: 'booking', param: 'bookingId' })
  open(@CurrentUser() user: Users, @Param('bookingId', ParseUUIDPipe) id: string) {
    return this.renewals.open(user, id);
  }

  @Post(':bookingId/offer')
  @HttpCode(200)
  offer(@CurrentUser() user: Users, @Param('bookingId', ParseUUIDPipe) id: string, @Body() dto: OfferYearDto) {
    return this.renewals.offer(user, id, dto);
  }

  @Post(':bookingId/not-renewing')
  @HttpCode(200)
  dontRenew(@CurrentUser() user: Users, @Param('bookingId', ParseUUIDPipe) id: string, @Body() dto: NotRenewingDto) {
    return this.renewals.dontRenew(user, id, dto);
  }

  @Post(':bookingId/ask-price')
  @HttpCode(200)
  askPrice(@CurrentUser() user: Users, @Param('bookingId', ParseUUIDPipe) id: string, @Body() dto: AskPriceDto) {
    return this.renewals.askPrice(user, id, dto);
  }

  @Post(':bookingId/answer-price')
  @HttpCode(200)
  answerPrice(@CurrentUser() user: Users, @Param('bookingId', ParseUUIDPipe) id: string, @Body() dto: AnswerPriceDto) {
    return this.renewals.answerPrice(user, id, dto.accept);
  }

  @Post(':bookingId/pay')
  @HttpCode(200)
  pay(@CurrentUser() user: Users, @Param('bookingId', ParseUUIDPipe) id: string, @Body() _agreed: PayRenewalDto) {
    return this.renewals.pay(user, id);
  }
}
