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
import { CautionService } from '@/modules/refunds/caution.service';
import { RefundsService } from '@/modules/refunds/refunds.service';
import { FinanceService } from './finance.service';
import { StaffCan, Sees } from '@/modules/staff/staff-can';

@ApiTags('Admin finance')
@Controller('admin/finance')
@Roles([ROLE.ADMIN])
export class FinanceController {
  constructor(
    private readonly finance: FinanceService,
    private readonly refunds: RefundsService,
    private readonly caution: CautionService,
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
  @Sees('payments', { item: 'payment' })
  @ApiOperation({ summary: 'A payment with its split, ledger, events and refunds' })
  payment(@Param('id', ParseUUIDPipe) id: string) {
    return this.finance.paymentDetail(id);
  }

  @Get('refunds')
  @Sees('payouts')
  @ApiOperation({ summary: 'Refunds sent or on their way' })
  listRefunds() {
    return this.refunds.listRefunds();
  }

  @Post('refunds/:id/sent-by-hand')
  @StaffCan('money', { item: 'refund', did: ({ name }) => `Recorded refund ${name} as sent by hand` })
  @ApiOperation({ summary: "Record a caution fee sent by bank transfer after Paystack couldn't" })
  async refundSentByHand(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RecordTransferDto, @CurrentUser() user: Users) {
    await this.caution.sentByHand(id, user.id, dto.reference.trim());
    return this.refunds.listRefunds();
  }

  @Get('payouts')
  @ApiOperation({ summary: "Landlords' rent by stage: pending, available, paid, to recover" })
  payouts(@Query() q: AdminPayoutsQueryDto) {
    return this.finance.listPayouts(q);
  }

  @Post('payouts/:id/paid')
  @StaffCan('money', { item: 'allocation', did: ({ name }) => `Recorded the payout for booking ${name} as sent by hand` })
  @ApiOperation({ summary: "Record that a landlord's rent was sent" })
  recordPayout(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordTransferDto,
    @CurrentUser() user: Users,
  ) {
    return this.finance.recordPayout(id, user.id, dto);
  }

  @Post('allocations/:id/recovered')
  @StaffCan('money', { item: 'allocation', did: ({ name }) => `Recorded money back for booking ${name}` })
  @ApiOperation({ summary: 'A share refunded after payout has been paid back' })
  recovered(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecordTransferDto,
    @CurrentUser() user: Users,
  ) {
    return this.finance.markRecovered(id, user.id, dto);
  }

  @Get('payout-settings')
  @Sees('payouts')
  @ApiOperation({ summary: 'Automatic payout settings and the last run' })
  payoutSettings() {
    return this.payoutsService.settings();
  }

  @Put('payout-settings')
  @StaffCan('settings', { item: 'setting', did: ({ body }) => (body.autoEnabled ? 'Turned on daily payouts' : 'Turned off daily payouts') })
  @ApiOperation({ summary: 'Switch the daily payouts on or off' })
  updatePayoutSettings(@Body() dto: PayoutSettingsDto, @CurrentUser() user: Users) {
    return this.payoutsService.updateSettings(user.id, dto);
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
  @Sees('bookings', { item: 'booking', param: 'bookingId' })
  @Roles([ROLE.ADMIN, ROLE.TENANT])
  @ApiOperation({ summary: 'Invoice for the payment that paid for a booking' })
  invoiceForBooking(@Param('bookingId', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.finance.invoiceForBooking(id, user);
  }

  @Get(':paymentId')
  @Sees('payments', { item: 'payment', param: 'paymentId' })
  @Roles([ROLE.ADMIN, ROLE.TENANT])
  @ApiOperation({ summary: 'Invoice for a paid booking' })
  invoice(@Param('paymentId', ParseUUIDPipe) id: string, @CurrentUser() user: Users) {
    return this.finance.invoice(id, user);
  }
}
