import { Controller, Get, Param, Post } from '@nestjs/common';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users } from '@database/entities';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { RefundsService } from './refunds.service';

@ApiTags('Refunds')
@Controller('refunds')
export class RefundsController {
  constructor(private readonly refundsService: RefundsService) {}

  @Get('pending')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'List payments requiring manual refund' })
  async listPending() {
    return this.refundsService.listPendingRefunds();
  }

  @Post(':paymentId/refund')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Refund a lost-race payment via Paystack' })
  async refund(@Param('paymentId') paymentId: string, @CurrentUser() user: Users) {
    return this.refundsService.refundLostRacePayment(paymentId, user.id);
  }
}
