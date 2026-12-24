// modules/staff-money/paid-booking.ts: a paid booking and where its money is, for staff who refund or cancel it.
import { ConflictException, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import { Booking } from '@entities/booking/booking.entity';
import { AllocationStatus, AllocationType, Payment, PaymentAllocation, PaymentStatus, Refund } from '@entities/payments';
import { homeName } from '@/modules/notifications/notification-words';
import { nairaFromKobo, personName } from '@/common/utils/format';
import { isLandlordShare } from '@/modules/payments/landlord-share';

export interface PaidBooking {
  booking: Booking;
  payment: Payment | null;
  tenant: string;
  landlord: string;
  home: string;
  zoneId: string | null;
  money: {
    paidKobo: number;
    rentKobo: number;
    feeKobo: number;
    landlordFeesKobo: number;
    cautionKobo: number;
    /** Still with TuCasa. */
    heldKobo: number;
    /** Already sent to the landlord or agent. */
    sentKobo: number;
    landlordHeldKobo: number;
    /** Part refunds and caution fee money that already went back to the tenant. */
    backKobo: number;
  };
}

const sum = (rows: PaymentAllocation[]) => rows.reduce((t, a) => t + Number(a.amountKobo), 0);

/** `paymentId` reads that payment even after it went back, to show what was in it. */
export async function paidBooking(em: EntityManager, bookingId: string, paymentId?: string): Promise<PaidBooking> {
  const booking = await em.findOne(Booking, { where: { id: bookingId }, relations: ['user', 'property', 'property.landlord', 'property.landlord.user'] });
  if (!booking) throw new NotFoundException('Booking not found');
  const payment = await em.findOne(Payment, { where: paymentId ? { id: paymentId } : { bookingId, status: PaymentStatus.SUCCESS }, order: { paidAt: 'DESC' } });
  const shares = payment ? await em.find(PaymentAllocation, { where: { paymentId: payment.id } }) : [];
  const back = payment ? await em.find(Refund, { where: { paymentId: payment.id, forCaution: true } }) : [];
  const theirs = shares.filter((a) => isLandlordShare(a) || a.type === AllocationType.AGENT_COMMISSION);
  const of = (type: AllocationType) => shares.filter((a) => a.type === type);
  return {
    booking,
    payment,
    tenant: personName(booking.user) ?? 'The tenant',
    landlord: personName(booking.property?.landlord?.user) ?? 'The landlord',
    home: booking.property ? homeName(booking.property) : 'the home',
    zoneId: booking.property?.zoneId ?? null,
    money: {
      paidKobo: Number(payment?.amountKobo ?? 0),
      rentKobo: sum(shares.filter((a) => a.type === AllocationType.RENT || a.type === AllocationType.AGENT_COMMISSION)),
      feeKobo: sum(of(AllocationType.COMMISSION).filter((a) => a.status !== AllocationStatus.REFUNDED || payment?.status !== PaymentStatus.SUCCESS)),
      landlordFeesKobo: sum(of(AllocationType.AGREEMENT_FEE)),
      cautionKobo: sum(of(AllocationType.CAUTION_FEE)),
      heldKobo: sum(theirs.filter((a) => a.status === AllocationStatus.HELD)),
      sentKobo: sum(theirs.filter((a) => a.status === AllocationStatus.RELEASED)),
      landlordHeldKobo: sum(shares.filter((a) => a.type === AllocationType.RENT && a.status === AllocationStatus.HELD)),
      backKobo: back.reduce((t, r) => t + Number(r.amountKobo), 0),
    },
  };
}

/** Once part of a payment has gone back, all of it can't. Say so before anyone presses send or asks for a second yes. */
export function assertNoneBack(paid: PaidBooking) {
  if (paid.money.backKobo) throw new ConflictException({ code: 'PART_REFUNDED', message: `${nairaFromKobo(paid.money.backKobo)} of this payment has already gone back, so the whole of it can't be refunded.` });
}

/** "Ngozi" from "Ngozi Eze" */
export const first = (name: string) => name.split(' ')[0];
