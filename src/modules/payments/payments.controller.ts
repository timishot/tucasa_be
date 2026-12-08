import { PayoutDetailsDto } from '@/common/dto/agent.dto';
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Put,
  Query,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users } from '@database/entities';
import { PaymentsService } from './payments.service';
import { InitializePaymentDto } from '@/common/dto/initialize-payment.dto';
import { PaymentEventSource } from '@entities/payments';


@ApiTags('Payments')
@Controller('payments')
export class PaymentsController {
  constructor(private readonly paymentsService: PaymentsService) {}

  @Post('initialize')
  @Roles([ROLE.TENANT])
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Initialize a Paystack payment for a booking' })
  @ApiResponse({ status: 200, description: 'Returns authorization URL' })
  async initialize(
    @Body() dto: InitializePaymentDto,
    @CurrentUser() user: Users,
  ) {
    return this.paymentsService.initializePayment(dto.bookingId, user);
  }

  @Get('landlord/earnings')
  @Roles([ROLE.LANDLORD])
  @ApiOperation({
    summary: "The landlord's rent from paid bookings: pending (2 working-day hold), available, paid",
  })
  async landlordEarnings(@CurrentUser() user: Users) {
    return this.paymentsService.landlordEarnings(user.id);
  }

  @Put('landlord/payout-details')
  @Roles([ROLE.LANDLORD])
  @ApiOperation({ summary: 'Set the bank account TuCasa sends the landlord\'s rent to' })
  async landlordPayoutDetails(@CurrentUser() user: Users, @Body() dto: PayoutDetailsDto) {
    return this.paymentsService.updateLandlordPayoutDetails(user.id, dto);
  }

  @Get('verify')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: 'Verify a payment after Paystack redirect' })
  async verify(@Query('reference') reference: string) {
    if (!reference) {
      throw new BadRequestException('reference query param required');
    }
    return this.paymentsService.verifyAndConfirm(
      reference,
      PaymentEventSource.CALLBACK,
    );
  }
}
