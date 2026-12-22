import { Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Role as ROLE } from '@/common/enums/role.enum';
import { Users } from '@database/entities';
import { CancellationsService } from './cancellations.service';

@ApiTags('Bookings')
@Controller('bookings/:bookingId/cancellation')
@Roles([ROLE.TENANT])
export class CancellationsController {
  constructor(private readonly cancellations: CancellationsService) {}

  @Get()
  @ApiOperation({ summary: 'What cancelling a paid booking gives back, or where its refund has got to' })
  async view(@Param('bookingId', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return { cancellation: await this.cancellations.view(id, user.id) };
  }

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Cancel a booking within 48 hours of paying; TuCasa keeps its service fee' })
  async cancel(@Param('bookingId', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return { cancellation: await this.cancellations.cancel(id, user.id) };
  }
}
