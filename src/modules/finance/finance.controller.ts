import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users } from '@database/entities';
import {
  AdminLedgerQueryDto,
  AdminPaymentsQueryDto,
  AdminPayoutsQueryDto,
  PayoutSettingsDto,
  RecordTransferDto,
  RefundPaymentDto,
} from '@/common/dto/finance.dto';
import { PayoutsService } from '@/modules/payouts/payouts.service';
import { RefundsService } from '@/modules/refunds/refunds.service';
import { FinanceService } from './finance.service';

@ApiTags('Admin finance')
@Controller('admin/finance')
@Roles([ROLE.ADMIN])
export class FinanceController {
  constructor(
    private readonly finance: FinanceService,
    private readonly refunds: RefundsService,
    private readonly payoutsService: PayoutsService,
  ) {}

  @Get('summary')
  @ApiOperation({ summary: 'Money in, shares owed and paid, refunds' })
  summary() {
    return this.finance.summary();
  }

  @Get('payments')
  @ApiOperation({ summary: 'All payments, newest first' })
  payments(@Query() q: AdminPaymentsQueryDto) {
    return this.finance.listPayments(q);
  }

  @Get('payments/:id')
  @ApiOperation({ summary: 'A payment with its split, ledger, events and refunds' })
  payment(@Param('id', ParseUUIDPipe) id: string) {
    return this.finance.paymentDetail(id);
  }

  @Post('payments/:id/refund')
  @ApiOperation({ summary: 'Refund a payment by Paystack or record a manual refund' })
  refund(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RefundPaymentDto,
    @CurrentUser() user: Users,
  ) {
    return this.refunds.refundPayment(id, user.id, dto);
  }

  @Get('refunds')
  @ApiOperation({ summary: 'Refunds sent or on their way' })
  listRefunds() {
    return this.refunds.listRefunds();
  }

  @Get('payouts')
  @ApiOperation({ summary: "Landlords' rent by stage: pending, available, paid, to recover" })
  payouts(@Query() q: AdminPayoutsQueryDto) {
    return this.finance.listPayouts(q);
  }

  @Post('payouts/:id/paid')
  @ApiOperation({ summary: "Record that a landlord's rent was sent" })
  recordPayout(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordTransferDto,
    @CurrentUser() user: Users,
  ) {
    return this.finance.recordPayout(id, user.id, dto);
  }

  @Post('allocations/:id/recovered')
  @ApiOperation({ summary: 'A share refunded after payout has been paid back' })
  recovered(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordTransferDto,
    @CurrentUser() user: Users,
  ) {
    return this.finance.markRecovered(id, user.id, dto);
  }

  @Get('payout-settings')
  @ApiOperation({ summary: 'Automatic payout settings and the last run' })
  payoutSettings() {
    return this.payoutsService.settings();
  }

  @Put('payout-settings')
  @ApiOperation({ summary: 'Switch automatic payouts on/off and set the approval limit' })
  updatePayoutSettings(@Body() dto: PayoutSettingsDto, @CurrentUser() user: Users) {
    return this.payoutsService.updateSettings(user.id, {
      autoEnabled: dto.autoEnabled,
      approvalThresholdKobo:
        dto.approvalThresholdKobo === undefined ? undefined : (dto.approvalThresholdKobo ?? null),
    });
  }

  @Post('payouts/run')
  @ApiOperation({ summary: 'Send every ready landlord and agent share by Paystack now' })
  runPayouts(@CurrentUser() user: Users) {
    return this.payoutsService.runNow(user.id);
  }

  @Post('shares/:id/send')
  @ApiOperation({ summary: 'Send one landlord or agent share by Paystack transfer (send, approve or retry)' })
  sendShare(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.payoutsService.send(id, user.id);
  }

  @Get('ledger')
  @ApiOperation({ summary: 'Ledger entries, newest first' })
  ledger(@Query() q: AdminLedgerQueryDto) {
    return this.finance.ledger(q);
  }

  @Get('ledger/balances')
  @ApiOperation({ summary: 'Balance of every ledger account' })
  balances() {
    return this.finance.balances();
  }
}

/** Invoices are for the admin and the tenant who paid. */
@ApiTags('Invoices')
@Controller('invoices')
export class InvoicesController {
  constructor(private readonly finance: FinanceService) {}

  @Get('booking/:bookingId')
  @Roles([ROLE.ADMIN, ROLE.TENANT])
  @ApiOperation({ summary: 'Invoice for the payment that paid for a booking' })
  invoiceForBooking(@Param('bookingId', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.finance.invoiceForBooking(id, user);
  }

  @Get(':paymentId')
  @Roles([ROLE.ADMIN, ROLE.TENANT])
  @ApiOperation({ summary: 'Invoice for a paid booking' })
  invoice(@Param('paymentId', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.finance.invoice(id, user);
  }
}
