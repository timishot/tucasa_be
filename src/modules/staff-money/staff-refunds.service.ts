import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Users } from '@database/entities';
import { BookingStatus } from '@entities/booking/booking.entity';
import { Payment, RefundStatus } from '@entities/payments';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { nairaFromKobo as naira } from '@/common/utils/format';
import { ApprovalsService } from '@/modules/approvals/approvals.service';
import { BookingsService } from '@/modules/booking/booking.service';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import { theHome } from '@/modules/notifications/notification-words';
import { RefundsService } from '@/modules/refunds/refunds.service';
import { StaffService } from '@/modules/staff/staff.service';
import { ViewingHostsService } from '@/modules/viewings/viewing-hosts.service';
import { ViewingMoneyService } from '@/modules/viewings/viewing-money.service';
import { ViewingFlagsService } from '@/modules/viewings/viewing-flags.service';
import { MoneyGateService } from './money-gate.service';
import { assertNoneBack, first, paidBooking, type PaidBooking } from './paid-booking';
import type { CancelBookingDto, RefundPaymentByStaffDto } from './staff-money.dto';

const WHY = { tenant: 'The tenant asked', landlord: "The landlord can't go ahead", tucasa: 'Cancelled by TuCasa' } as const;

/** Staff cancelling a booking or giving a whole payment back. */
@Injectable()
export class StaffRefundsService {
  constructor(
    private readonly ds: DataSource,
    private readonly gate: MoneyGateService,
    private readonly approvals: ApprovalsService,
    private readonly staff: StaffService,
    private readonly refunds: RefundsService,
    private readonly bookings: BookingsService,
    private readonly flagged: ViewingFlagsService,
    private readonly hosts: ViewingHostsService,
    private readonly viewingMoney: ViewingMoneyService,
    private readonly notifications: NotificationsService,
  ) {
    gate.handle('payment', {
      send: async (a, by, approvedBy) => {
        const refund = await this.refunds.refundPayment(a.paymentId, by, a.dto, { approvedBy });
        // The booking is closed either way, and this can be sent again.
        if (refund.status === RefundStatus.FAILED) throw new BadRequestException(`${refund.failureReason ?? "Paystack didn't take the refund."} You can send it again.`);
      },
    });
    gate.handle('cancel', { send: (a, by, approvedBy) => this.sendCancel(a.bookingId, a.dto, by, approvedBy) });
  }

  async asked(me: StaffMember, paymentId: string) {
    return { approval: await this.approvals.latestFor(me, 'refund', paymentId) };
  }

  async refundPayment(me: StaffMember, paymentId: string, dto: RefundPaymentByStaffDto) {
    const payment = await this.ds.getRepository(Payment).findOneBy({ id: paymentId });
    if (!payment) throw new NotFoundException('Payment not found');
    const paid = await paidBooking(this.ds.manager, payment.bookingId, paymentId);
    assertNoneBack(paid);
    const amountKobo = Number(payment.amountKobo) - (await this.refunds.serviceFeeKept(paymentId));
    const status = await this.gate.run(me, {
      kind: 'payment',
      args: { paymentId, dto },
      amountKobo,
      title: `Refund for ${paid.booking.bookingReference}`,
      reason: dto.reason.trim(),
      itemType: 'payment',
      itemId: paymentId,
      item: payment.reference,
      zoneId: paid.zoneId,
      detail: this.detail(paid, amountKobo, [['How', dto.method === 'paystack' ? 'Back the way it was paid' : `Bank transfer already sent, ${dto.reference ?? ''}`]], `/payments/${paymentId}`),
    });
    if (status === 'sent') await this.staff.log(me, { did: `Refunded ${naira(amountKobo)} for ${paid.booking.bookingReference}`, itemType: 'payment', itemId: paymentId, item: payment.reference, why: dto.reason.trim(), zoneId: paid.zoneId });
    return { status };
  }

  /** What each reason would give back, before staff choose. */
  async cancelOptions(me: StaffMember, bookingId: string) {
    const paid = await paidBooking(this.ds.manager, bookingId);
    const { paidKobo, feeKobo, sentKobo, heldKobo, backKobo } = paid.money;
    return {
      paid: !!paid.payment,
      canCancel: this.canCancel(paid),
      refundKobo: { tenant: paidKobo - feeKobo, landlord: paidKobo, tucasa: paidKobo },
      feeKobo,
      sentKobo,
      heldKobo,
      /** Some of it already went back, so staff can't cancel and refund the whole. */
      backKobo,
      approval: await this.approvals.latestFor(me, 'refund', bookingId),
    };
  }

  private canCancel(paid: PaidBooking) {
    return !paid.money.backKobo && [BookingStatus.PENDING, BookingStatus.CONFIRMED, BookingStatus.COMPLETED].includes(paid.booking.status);
  }

  async cancel(me: StaffMember, bookingId: string, dto: CancelBookingDto) {
    const paid = await paidBooking(this.ds.manager, bookingId);
    assertNoneBack(paid);
    if (!this.canCancel(paid)) throw new BadRequestException('This booking is already closed');
    const amountKobo = paid.payment ? paid.money.paidKobo - (dto.why === 'tenant' ? paid.money.feeKobo : 0) : 0;
    const reference = paid.booking.bookingReference;
    const status = await this.gate.run(me, {
      kind: 'cancel',
      args: { bookingId, dto },
      amountKobo,
      title: `Cancel ${reference} and refund`,
      reason: dto.message.trim(),
      itemType: 'booking',
      itemId: bookingId,
      item: reference,
      zoneId: paid.zoneId,
      detail: this.detail(paid, amountKobo, [['Why', WHY[dto.why]], ...(paid.money.sentKobo ? ([['Already paid out, to get back', naira(paid.money.sentKobo)]] as [string, string][]) : [])], `/bookings/${bookingId}`),
    });
    if (status === 'sent')
      await this.staff.log(me, { did: amountKobo ? `Cancelled booking ${reference} and refunded ${naira(amountKobo)}` : `Cancelled booking ${reference}`, itemType: 'booking', itemId: bookingId, item: reference, why: `${WHY[dto.why]}. ${dto.message.trim()}`, zoneId: paid.zoneId });
    return { status, refundKobo: amountKobo };
  }

  private async sendCancel(bookingId: string, dto: CancelBookingDto, by: string, approvedBy: string) {
    const paid = await paidBooking(this.ds.manager, bookingId);
    const message = dto.message.trim();
    if (paid.payment) await this.refunds.refundPayment(paid.payment.id, by, { method: 'paystack', reason: `${WHY[dto.why]}: ${message}` }, { approvedBy, keepServiceFee: dto.why === 'tenant' });
    else await this.bookings.updateStatus(bookingId, { status: BookingStatus.CANCELLED, cancellationReason: message }, by);
    await this.viewingMoney.cancelForBooking(bookingId, dto.why === 'tenant' ? 'tenant' : 'landlord').catch(() => undefined);

    const propertyId = paid.booking.propertyId;
    if (dto.why === 'tucasa') await this.flagged.takeDown(await this.ds.getRepository(Users).findOneByOrFail({ id: approvedBy }), propertyId, message);
    // Off TuCasa until the landlord puts it back themselves.
    else if (dto.why === 'landlord') await this.ds.getRepository(Property).update({ id: propertyId, status: PropertyStatus.PUBLISHED }, { status: PropertyStatus.INACTIVE });

    const home = theHome(paid.booking.property);
    const kept = dto.why === 'tenant' && paid.money.feeKobo ? ` The ${naira(paid.money.feeKobo)} service fee isn't refunded.` : '';
    void this.notifications.tell(paid.booking.userId, {
      key: `booking-cancelled:${bookingId}`,
      text: `Your booking for ${home} is cancelled. ${message}${kept}`,
      link: { label: 'See your booking', href: `/tenant/booking/confirmation/${bookingId}` },
    });
    void this.hosts.tellOwners(propertyId, `Booking ${paid.booking.bookingReference} is cancelled`, [
      `${paid.tenant}'s booking for ${home} is cancelled. ${message}`,
      ...(paid.money.sentKobo ? ['What we already paid out for it has to come back. We will be in touch about that.'] : []),
      ...(dto.why === 'landlord' ? ["The home is off TuCasa until you put it back. Open it and choose Unpause when it's ready."] : []),
    ]);
  }

  private detail(paid: PaidBooking, amountKobo: number, more: [string, string][], href: string) {
    const { money } = paid;
    return {
      groups: [
        { title: 'Booking', rows: [['Tenant', paid.tenant], ['Booking', paid.booking.bookingReference], ['Home', paid.home], ['Landlord', paid.landlord], ...more] as [string, string][] },
        { title: 'Money', rows: [[`${first(paid.tenant)} paid`, naira(money.paidKobo)], ['Refund', naira(amountKobo)], ['Held payouts, cancelled', naira(money.heldKobo)]] as [string, string][] },
      ],
      approve: { title: `Approve ${naira(amountKobo)} to ${first(paid.tenant)}?`, text: "The money goes back straight away and the booking is cancelled. You can't undo it.", action: 'Approve refund' },
      back: { title: 'Send this refund back?', text: 'No money moves and the booking stays as it is. Whoever asked sees your reason.' },
      meanwhile: 'The booking stays as it is until then.',
      done: `${naira(amountKobo)} is on its way back to ${paid.tenant}.`,
      href,
    };
  }
}
