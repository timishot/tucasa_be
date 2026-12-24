import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, UploadedFile, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { Role as ROLE } from '@/common/enums/role.enum';
import { MAX_ID_FILE_BYTES, type UploadedDocument } from '@/common/utils/file-type';
import { Me, MyZones } from '@/modules/staff/me.decorator';
import { AnyStaff, StaffCan, Sees } from '@/modules/staff/staff-can';
import { BankChangesService } from './bank-changes.service';
import { FeesService } from './fees.service';
import { PayoutBatchesService } from './payout-batches.service';
import { RefundCasesService } from './refund-cases.service';
import { RemovalsService } from './removals.service';
import { StaffRefundsService } from './staff-refunds.service';
import { AskFeeChangeDto, BankCodeDto, CancelBookingDto, DecideRefundDto, LandlordSaysDto, OpenRefundCaseDto, OwnRateDto, PayoutBatchDto, RefundPaymentByStaffDto, RemoveHomeDto, StartBankChangeDto } from './staff-money.dto';

const Photos = () => UseInterceptors(FilesInterceptor('photos', 6, { limits: { fileSize: MAX_ID_FILE_BYTES } }));

/** Money staff move or change. The services write the activity log, because a second person may be needed first. */
@ApiTags('Staff money')
@Controller('staff')
@Roles([ROLE.ADMIN])
export class StaffMoneyController {
  constructor(
    private readonly cases: RefundCasesService,
    private readonly refunds: StaffRefundsService,
    private readonly payouts: PayoutBatchesService,
    private readonly bank: BankChangesService,
    private readonly fees: FeesService,
    private readonly removals: RemovalsService,
  ) {}

  // ─── Refund cases ──────────────────────────────────────────

  @Get('refund-cases')
  @AnyStaff()
  listCases(@MyZones() zones: string[] | null) {
    return this.cases.list(zones);
  }

  @Post('refund-cases')
  @StaffCan(['support', 'cancel_booking', 'money'], { item: 'booking', param: 'bookingId' })
  @Photos()
  openCase(@Me() me: StaffMember, @Body() dto: OpenRefundCaseDto, @UploadedFiles() files: UploadedDocument[] = []) {
    return this.cases.open(me, dto, files);
  }

  @Get('refund-cases/:id')
  @AnyStaff({ item: 'refund_case' })
  oneCase(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.cases.one(me, id);
  }

  @Post('refund-cases/:id/photos')
  @StaffCan(['support', 'cancel_booking', 'money'], { item: 'refund_case' })
  @Photos()
  addPhotos(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @UploadedFiles() files: UploadedDocument[] = []) {
    return this.cases.addPhotos(me, id, files);
  }

  @Post('refund-cases/:id/landlord-says')
  @StaffCan(['support', 'cancel_booking', 'money'], { item: 'refund_case' })
  landlordSays(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: LandlordSaysDto) {
    return this.cases.landlordSays(me, id, dto.text);
  }

  @Post('refund-cases/:id/decide')
  @StaffCan('money', { item: 'refund_case' })
  decideCase(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideRefundDto) {
    return this.cases.decide(me, id, dto);
  }

  @Post('refund-cases/:id/reopen')
  @StaffCan(['support', 'money'], { item: 'refund_case' })
  reopenCase(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.cases.reopen(me, id);
  }

  /** A refund of the whole payment that waits for a second yes, or was turned down. */
  @Get('payments/:id/refund')
  @Sees('payments', { item: 'payment' })
  refundAsked(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.refunds.asked(me, id);
  }

  @Post('payments/:id/refund')
  @StaffCan('money', { item: 'payment' })
  refundPayment(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RefundPaymentByStaffDto) {
    return this.refunds.refundPayment(me, id, dto);
  }

  // ─── Cancelling a booking ──────────────────────────────────

  @Get('bookings/:id/cancel')
  @AnyStaff({ item: 'booking' })
  cancelOptions(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.refunds.cancelOptions(me, id);
  }

  @Post('bookings/:id/cancel')
  @StaffCan('cancel_booking', { item: 'booking' })
  cancelBooking(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CancelBookingDto) {
    return this.refunds.cancel(me, id, dto);
  }

  // ─── Payouts ───────────────────────────────────────────────

  @Get('payouts/due')
  @AnyStaff()
  duePayouts(@Me() me: StaffMember) {
    return this.payouts.view(me);
  }

  @Post('payouts/send')
  @StaffCan('money')
  sendPayouts(@Me() me: StaffMember, @Body() dto: PayoutBatchDto) {
    return this.payouts.send(me, dto);
  }

  @Post('payouts/shares/:id/send')
  @StaffCan('money', { item: 'allocation', did: ({ name }) => `Sent a payout for booking ${name}` })
  sendShare(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.payouts.sendOne(me, id);
  }

  // ─── Payout accounts ───────────────────────────────────────

  @Get('payout-accounts/:userId')
  @AnyStaff({ item: 'user', param: 'userId' })
  payoutAccount(@Me() me: StaffMember, @Param('userId', ParseUUIDPipe) userId: string) {
    return this.bank.view(me, userId);
  }

  @Post('payout-accounts')
  @StaffCan(['support', 'agents'], { item: 'user', param: 'userId' })
  @UseInterceptors(FileInterceptor('proof', { limits: { fileSize: MAX_ID_FILE_BYTES } }))
  startBankChange(@Me() me: StaffMember, @Body() dto: StartBankChangeDto, @UploadedFile() file?: UploadedDocument) {
    return this.bank.start(me, dto, file);
  }

  @Post('bank-changes/:id/code')
  @StaffCan(['support', 'agents'], { item: 'bank_change' })
  codeAgain(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.bank.again(me, id);
  }

  @Post('bank-changes/:id/confirm')
  @StaffCan(['support', 'agents'], { item: 'bank_change' })
  confirmBankChange(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: BankCodeDto) {
    return this.bank.confirm(me, id, dto.code);
  }

  @Delete('bank-changes/:id')
  @StaffCan(['support', 'agents'], { item: 'bank_change', did: ({ name }) => `Stopped changing ${name}'s payout account` })
  cancelBankChange(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.bank.cancel(me, id);
  }

  // ─── Fees ──────────────────────────────────────────────────

  @Get('pricing')
  @AnyStaff()
  pricing(@Me() me: StaffMember, @MyZones() zones: string[] | null) {
    return this.fees.view(me, zones);
  }

  @Post('pricing')
  @StaffCan('settings')
  askFee(@Me() me: StaffMember, @Body() dto: AskFeeChangeDto) {
    return this.fees.ask(me, dto);
  }

  @Post('homes/:id/own-rate')
  @StaffCan('assign', { item: 'home' })
  askOwnRate(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: OwnRateDto) {
    return this.fees.askOwnRate(me, id, dto);
  }

  @Delete('homes/:id/own-rate')
  @StaffCan('assign', { item: 'home' })
  removeOwnRate(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string) {
    return this.fees.removeOwnRate(me, id);
  }

  // ─── Removing a home ───────────────────────────────────────

  @Post('homes/:id/remove')
  @StaffCan('flags', { item: 'home' })
  removeHome(@Me() me: StaffMember, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RemoveHomeDto) {
    return this.removals.ask(me, id, dto.why);
  }
}
