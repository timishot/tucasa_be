import { AnyStaff, StaffCan } from '@/modules/staff/staff-can';
import { PaystackService, STAFF_LOOKUPS_A_DAY } from '@/modules/providers/paystack/paystack.service';
import {
  BadRequestException,
  Body,
  Controller,
  HttpException,
  Get,
  Post,
  Query,
  HttpCode,
  HttpStatus,
  Logger,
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
  private readonly logger = new Logger(PaymentsController.name);

  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly paystack: PaystackService,
  ) {}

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

  @Get('banks')
  @AnyStaff()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN, ROLE.TENANT])
  @ApiOperation({ summary: 'Banks TuCasa can send money to' })
  async banks() {
    return this.paystack.listBanks().catch((err) => {
      this.logger.warn(`Couldn't load the list of banks: ${err.message}`);
      throw new BadRequestException("We couldn't load the list of banks. Try again in a moment.");
    });
  }

  @Get('resolve-account')
  @StaffCan(['money', 'home_checks', 'support', 'settings'])
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @ApiOperation({ summary: 'The name on a bank account, checked with the bank' })
  async resolveAccount(@CurrentUser() user: Users, @Query('accountNumber') accountNumber: string, @Query('bankCode') bankCode: string) {
    if (!/^\d{10}$/.test(accountNumber ?? '') || !bankCode) {
      throw new BadRequestException('Give a 10-digit account number and a bank');
    }
    return this.paystack.verifyBankAccount(accountNumber, bankCode, user.id, user.role === ROLE.ADMIN ? STAFF_LOOKUPS_A_DAY : undefined).catch((err) => {
      if (err instanceof HttpException) throw err;
      throw new BadRequestException(`We couldn't find that account: ${err.message}`);
    });
  }
}
