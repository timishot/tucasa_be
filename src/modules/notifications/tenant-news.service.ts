import { Injectable, Logger } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { Role, Users } from '@database/entities';
import { type AskAgainWhy, Booking, BookingStatus } from '@entities/booking/booking.entity';
import { Conversation } from '@entities/message/conversation.entity';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { Viewing } from '@entities/viewing/viewing.entity';
import { Wishlist } from '@entities/wishlist/wishlist.entity';
import { nairaFromKobo, personName } from '@/common/utils/format';
import { capital, theHome, whenInLagos } from './notification-words';
import { NotificationsService } from './notifications.service';

const bookingPage = (id: string) => `/tenant/booking/confirmation/${id}`;
const viewingPage = (id: string) => `/tenant/viewings/${id}`;
const homePage = (id: string) => `/apartment/${id}`;
const chatKey = (conversationId: string) => `chat:${conversationId}`;
const ASK_AGAIN_WORDS: Record<AskAgainWhy, string> = { blurry: "it's too blurry", wrong: "it's the wrong document", pages_missing: 'pages are missing', out_of_date: "it's out of date" };
const LOOK_AGAIN = { label: 'Find another home', href: '/tenant/search/all' };

/**
 * What tenants are told when something happens to them. The services where it
 * happens call these after saving; none of them ever throws.
 */
@Injectable()
export class TenantNewsService {
  private readonly logger = new Logger(TenantNewsService.name);

  constructor(
    private readonly ds: DataSource,
    private readonly notifications: NotificationsService,
  ) {}

  // ─── Asking to book ──────────────────────────────────────

  /** A yes or a no from the landlord or their agent, or a yes taken back. */
  requestAnswered(bookingId: string, answeredBy: string) {
    return this.quietly('requestAnswered', async () => {
      const b = await this.booking(bookingId);
      const by = await this.sender(answeredBy);
      const home = theHome(b.property);
      const base = { fromName: by.name, setting: 'requestAnswered' } as const;
      if (b.status === BookingStatus.CONFIRMED) {
        const until = b.paymentWindowExpiresAt ? ` by ${whenInLagos(b.paymentWindowExpiresAt)}` : '';
        await this.notifications.tell(b.userId, {
          ...base,
          key: `answered:${b.id}`,
          text: `${by.called} said yes. Pay or book an inspection${until} to keep ${home}.`,
          link: { label: 'See options', href: bookingPage(b.id) },
        });
      } else if (b.status === BookingStatus.REJECTED) {
        await this.notifications.tell(b.userId, {
          ...base,
          key: `answered:${b.id}`,
          text: `${by.called} said no to your request for ${home}.`,
          link: LOOK_AGAIN,
        });
      } else {
        await this.notifications.tell(b.userId, {
          ...base,
          fromName: null,
          key: `closed:${b.id}`,
          text: `${by.called === 'TuCasa' ? 'TuCasa' : 'The landlord'} decided not to go ahead with ${home}, so your request is closed.`,
          link: LOOK_AGAIN,
        });
      }
    });
  }

  /** Whoever answers the request wants a document sent again. */
  documentAskedAgain(bookingId: string, askedBy: string, document: string, why: AskAgainWhy[], note?: string) {
    return this.quietly('documentAskedAgain', async () => {
      const b = await this.booking(bookingId);
      const by = await this.sender(askedBy);
      const reasons = why.map((w) => ASK_AGAIN_WORDS[w]).join(' and ');
      await this.notifications.tell(b.userId, {
        key: `document:${b.id}:${Date.now()}`,
        fromName: by.name,
        text: `${by.called} asked for your ${document.charAt(0).toLowerCase()}${document.slice(1)} again: ${reasons}.${note ? ` "${note}"` : ''} Your request for ${theHome(b.property)} stays open while you send it.`,
        link: { label: 'Send it again', href: `${bookingPage(b.id)}#documents` },
      });
    });
  }

  /** Whoever answers the request wants something that didn't come with it. */
  documentAskedFor(bookingId: string, askedBy: string, document: string, note?: string) {
    return this.quietly('documentAskedFor', async () => {
      const b = await this.booking(bookingId);
      const by = await this.sender(askedBy);
      await this.notifications.tell(b.userId, {
        key: `document:${b.id}:${Date.now()}`,
        fromName: by.name,
        text: `${by.called} asked for a document with your request for ${theHome(b.property)}: ${document.charAt(0).toLowerCase()}${document.slice(1)}.${note ? ` "${note}"` : ''} Your request stays open while you send it.`,
        link: { label: 'Send it', href: `${bookingPage(b.id)}#documents` },
      });
    });
  }

  /** Under a day left to pay. */
  timeToPayEnding(bookingIds: string[]) {
    return this.eachBooking('timeToPayEnding', bookingIds, (b) => ({
      key: `pay-soon:${b.id}`,
      text: `Your time to pay for ${theHome(b.property)} ends ${whenInLagos(b.paymentWindowExpiresAt!)}.`,
      link: { label: 'See options', href: bookingPage(b.id) },
      setting: 'paymentReminder' as const,
    }));
  }

  timeToPayEnded(bookingIds: string[]) {
    return this.eachBooking('timeToPayEnded', bookingIds, (b) => ({
      key: `closed:${b.id}`,
      text: `Your time to pay for ${theHome(b.property)} has ended. You can ask again if it's still free.`,
      link: { label: 'See the home', href: homePage(b.propertyId) },
    }));
  }

  // ─── Paying ──────────────────────────────────────────────

  /** One tenant got the home: tell them, everyone else who asked, and everyone who saved it. */
  rented(bookingId: string, closedBookingIds: string[]) {
    return this.quietly('rented', async () => {
      const b = await this.booking(bookingId);
      const home = theHome(b.property);
      await this.notifications.tell(b.userId, {
        key: `paid:${b.id}`,
        text: `Your payment for ${home} went through. It's yours.`,
        link: { label: 'See your receipt', href: `/tenant/booking/invoice/${b.id}` },
      });
      const others = await this.ds.getRepository(Booking).find({ where: { id: In(closedBookingIds) } });
      for (const o of others)
        await this.notifications.tell(o.userId, {
          key: `closed:${o.id}`,
          text: `Someone else has rented ${home}, so your request is closed.`,
          link: LOOK_AGAIN,
        });
      const told = [b.userId, ...others.map((o) => o.userId)];
      await this.notifications.tell(
        (await this.savedBy(b.propertyId)).filter((id) => !told.includes(id)),
        {
          key: `saved-rented:${b.id}`,
          text: `Someone has rented ${home}, a home you saved.`,
          link: LOOK_AGAIN,
          setting: 'savedHomeChanged',
        },
      );
    });
  }

  /** Their money arrived but didn't get them the home. */
  paidTooLate(bookingId: string, amountKobo: number, cause?: string) {
    return this.eachBooking('paidTooLate', [bookingId], (b) => {
      const home = theHome(b.property);
      const why =
        cause === 'duplicate'
          ? `You paid for ${home} twice.`
          : cause === 'approval_ended'
            ? `Your payment for ${home} came after your time to pay ended.`
            : cause === 'taken_down'
              ? `We've taken ${home} down while we look into it, so you can't rent it right now.`
              : cause === 'offer_changed'
                ? `The price for ${home} changed before you paid. Your approval still stands, so you can pay again from your booking.`
            : `Someone else paid for ${home} just before you.`;
      return {
        key: `pay-back:${b.id}`,
        text: `${why} TuCasa will send your ${nairaFromKobo(amountKobo)} back.`,
        link: { label: 'See your booking', href: bookingPage(b.id) },
      };
    });
  }

  refundSent(refund: { id: string; bookingId: string; amountKobo: number | string }) {
    return this.eachBooking('refundSent', [refund.bookingId], (b) => ({
      key: `refund:${refund.id}`,
      text: `Your ${nairaFromKobo(Number(refund.amountKobo))} for ${theHome(b.property)} is on its way back to you.`,
      link: { label: 'See your refund', href: bookingPage(b.id) },
    }));
  }

  // ─── Inspections ─────────────────────────────────────────

  inspectionConfirmed(viewingId: string) {
    return this.aboutViewing(viewingId, (v, host) => ({
      key: `inspection-yes:${v.id}`,
      emailed: true,
      fromName: host.name,
      text: `${host.called} confirmed your inspection on ${whenInLagos(v.startsAt)}.`,
      link: { label: 'See your code', href: viewingPage(v.id) },
    }));
  }

  inspectionCancelledByHost(viewingId: string) {
    return this.aboutViewing(viewingId, (v, host) => ({
      key: `inspection-off:${v.id}`,
      fromName: host.name,
      text: `${host.called} can't make your inspection on ${whenInLagos(v.startsAt)}.${this.feeBack(v)}`,
      link: { label: 'Pick another time', href: `/tenant/viewings/book/${v.bookingId}` },
    }));
  }

  /** We took the home down while we look into it. The fee, if they paid one, has its own message. */
  inspectionCancelledByTuCasa(viewingId: string) {
    return this.aboutViewing(viewingId, (v) => ({
      key: `inspection-off:${v.id}`,
      text: `Don't go to your inspection of ${theHome(v.property)} on ${whenInLagos(v.startsAt)}. TuCasa has taken the home down while we look into it.`,
      link: { label: 'See your inspection', href: viewingPage(v.id) },
    }));
  }

  newTimeSuggested(viewingId: string) {
    return this.aboutViewing(viewingId, (v, host) => ({
      key: `inspection-new-time:${v.id}:${v.suggestedAt!.getTime()}`,
      emailed: true,
      fromName: host.name,
      text: `${host.called} can't do ${whenInLagos(v.startsAt)} and suggests ${whenInLagos(v.suggestedStartsAt!)} instead.`,
      link: { label: 'Accept or pick another', href: viewingPage(v.id) },
    }));
  }

  /** Closed 12 hours before: the host never answered, or nobody settled on a new time. */
  inspectionNotConfirmed(viewingId: string) {
    return this.aboutViewing(viewingId, (v, host) => ({
      key: `inspection-off:${v.id}`,
      text: `${
        v.suggestedStartsAt
          ? `You didn't answer ${host.called}'s new time for ${theHome(v.property)}, so the inspection is closed.`
          : `${host.called} didn't confirm your inspection on ${whenInLagos(v.startsAt)} in time.`
      }${this.feeBack(v)}`,
      link: { label: 'Pick another time', href: `/tenant/viewings/book/${v.bookingId}` },
    }));
  }

  // ─── For whoever shows the home ──────────────────────────

  newInspectionRequest(viewingId: string) {
    return this.aboutShowing(viewingId, '', (v, tenant) => ({
      key: `showing-new:${v.id}`,
      text: `${tenant} booked an inspection of ${theHome(v.property)} for ${whenInLagos(v.startsAt)}. Confirm it at least 12 hours before, or it closes and ${v.feeKobo ? 'the fee goes back to them' : 'they have to pick another time'}.`,
      label: 'Confirm it',
    }));
  }

  showingNotConfirmed(viewingId: string) {
    return this.aboutShowing(viewingId, '', (v, tenant) => ({
      key: `showing-closed:${v.id}`,
      text: `${tenant}'s inspection on ${whenInLagos(v.startsAt)} is cancelled, because ${v.suggestedStartsAt ? 'they never answered your new time' : "it wasn't confirmed 12 hours before"}.${v.feeKobo ? ' They got their fee back.' : ''}`,
      label: 'See inspections',
    }));
  }

  /** Check in has just opened. */
  showingSoon(viewingId: string) {
    return this.aboutShowing(viewingId, `/${viewingId}/check-in`, (v, tenant) => ({
      key: `showing-soon:${v.id}:${v.startsAt.getTime()}`,
      text: `${tenant}'s visit to ${theHome(v.property)} is at ${whenInLagos(v.startsAt).split(', ')[1]}. Check them in with their 4-digit code when they arrive.`,
      label: 'Check them in',
    }));
  }

  didYouSeeIt(viewingId: string) {
    return this.aboutViewing(viewingId, (v, host) => ({
      key: `inspection-seen:${v.id}`,
      emailed: true,
      text: `Did you see ${theHome(v.property)}? ${host.called} says you did.${this.answerBy(v)}`,
      link: { label: 'Tell us', href: viewingPage(v.id) },
    }));
  }

  markedAsMissed(viewingId: string) {
    return this.aboutViewing(viewingId, (v, host) => ({
      key: `inspection-missed:${v.id}`,
      fromName: host.name,
      text: `${host.called} says you didn't come to your inspection. If you did, tell us${v.tenantAnswerBy ? ` by ${whenInLagos(v.tenantAnswerBy)}` : ''}.`,
      link: { label: 'Tell us', href: viewingPage(v.id) },
    }));
  }

  inspectionFeeBack(viewingId: string) {
    return this.aboutViewing(viewingId, (v) => ({
      key: `inspection-refund:${v.id}`,
      text: `Your ${nairaFromKobo(v.feeKobo)} inspection fee for ${theHome(v.property)} is on its way back to you.`,
      link: { label: 'See your inspection', href: viewingPage(v.id) },
    }));
  }

  /** Staff asked both sides about a visit the tenant was marked as missing. */
  missedVisitDecided(viewingId: string) {
    return this.aboutViewing(viewingId, (v, host) => ({
      key: `inspection-missed-decided:${v.id}`,
      text: v.refundedAt
        ? `We looked into your inspection of ${theHome(v.property)}.${this.feeBack(v)}`
        : `We looked into your inspection of ${theHome(v.property)} and couldn't confirm you were there${v.feeKobo > 0 ? `, so ${host.called} keeps the fee` : ''}.`,
      link: { label: 'See your inspection', href: viewingPage(v.id) },
    }));
  }

  chargeReportDecided(viewingId: string, confirmed: boolean, refundedKobo: number) {
    return this.aboutViewing(viewingId, (v) => ({
      key: `charge-report:${v.id}`,
      text: confirmed
        ? `We confirmed your report about ${theHome(v.property)}.${refundedKobo ? ` Your ${nairaFromKobo(refundedKobo)} inspection fee is on its way back to you.` : ''}`
        : `We looked into your report about ${theHome(v.property)} and couldn't confirm it.`,
      link: { label: 'See your report', href: `${viewingPage(v.id)}/report` },
    }));
  }

  // ─── Repairs ─────────────────────────────────────────────

  /** `eventId` is what happened on the repair, so each thing is only listed once. */
  repairNews(tenantId: string, repairId: string, eventId: string, text: string, fromName: string | null = null) {
    return this.notifications.tell(tenantId, {
      key: `repair:${eventId}`,
      fromName,
      text,
      link: { label: 'See it', href: `/tenant/repairs/${repairId}` },
    });
  }

  // ─── Another year ────────────────────────────────────────

  /** `what` names the thing that happened, so it's only listed once. */
  renewalNews(tenantId: string, bookingId: string, what: string, text: string, opts: { fromName?: string | null; label?: string; reminder?: boolean } = {}) {
    return this.notifications.tell(tenantId, {
      key: `renewal:${bookingId}:${what}`,
      fromName: opts.fromName ?? null,
      text,
      link: { label: opts.label ?? 'See it', href: `/tenant/renewal/${bookingId}` },
      setting: opts.reminder ? 'paymentReminder' : undefined,
    });
  }

  // ─── Moving out ──────────────────────────────────────────

  movingOutNews(tenantId: string, bookingId: string, what: string, text: string, fromName: string | null = null) {
    return this.notifications.tell(tenantId, {
      key: `moving-out:${bookingId}:${what}`,
      fromName,
      text,
      link: { label: 'See it', href: `/tenant/moving-out/${bookingId}` },
    });
  }

  // ─── Reviews ─────────────────────────────────────────────

  rateVisit(viewingId: string) {
    return this.aboutViewing(viewingId, (v, host) => ({
      key: `rate-visit:${v.id}`,
      fromName: host.name,
      text: `${host.called} showed you ${theHome(v.property)}. How was the visit?`,
      link: { label: 'Rate your visit', href: `${viewingPage(v.id)}/rate` },
      setting: 'reviewReminder' as const,
    }));
  }

  rateStay(bookingId: string, kind: 'month' | 'year') {
    return this.eachBooking('rateStay', [bookingId], (b) => ({
      key: `rate-${kind}:${b.id}`,
      text: kind === 'month' ? `You've lived in ${theHome(b.property)} for a month. How is it?` : `Your year in ${theHome(b.property)} is nearly up. How was it?`,
      link: { label: kind === 'month' ? 'Leave a review' : 'Rate your year', href: `/tenant/booking/review/${b.id}` },
      setting: 'reviewReminder' as const,
    }));
  }

  /** `what` names the thing that happened, so it's only listed once. */
  reviewNews(tenantId: string, what: string, text: string, emailed = false) {
    return this.notifications.tell(tenantId, { key: `review:${what}`, text, emailed });
  }

  // ─── Their ID ────────────────────────────────────────────

  idChecked(userId: string, sentAt: Date | null) {
    return this.notifications.tell(userId, {
      key: `id:${sentAt?.getTime() ?? 0}`,
      emailed: true,
      text: 'Your ID was checked. You can now ask to book any home.',
    });
  }

  idTurnedDown(userId: string, sentAt: Date | null, reason: string) {
    return this.notifications.tell(userId, {
      key: `id:${sentAt?.getTime() ?? 0}`,
      emailed: true,
      text: `We couldn't check your ID. ${reason}`,
      link: { label: 'Fix it', href: '/tenant/id-check' },
    });
  }

  // ─── Messages ────────────────────────────────────────────

  /** One line for each chat, however many messages are waiting in it. */
  newMessage(conversation: Conversation, senderId: string, receiverId: string, missedCall = false) {
    return this.quietly('newMessage', async () => {
      const from = await this.sender(senderId, 'Someone');
      const about = conversation.item?.title ?? (conversation.property ? theHome(conversation.property) : null);
      await this.notifications.tell(receiverId, {
        key: chatKey(conversation.id),
        fromName: from.called,
        text: `${from.called} ${missedCall ? 'called you' : 'sent you a message'}${about ? ` about ${about}` : ''}.`,
        link: { label: 'Read it', href: `/tenant/messages?c=${conversation.id}` },
        setting: 'newMessage',
        again: true,
      });
    });
  }

  chatRead(conversationId: string, userId: string) {
    return this.notifications.seen(userId, chatKey(conversationId));
  }

  // ─── Homes they saved ────────────────────────────────────

  priceChanged(propertyId: string, was: number, now: number) {
    return this.quietly('priceChanged', async () => {
      const property = await this.ds.getRepository(Property).findOneByOrFail({ id: propertyId });
      if (property.status !== PropertyStatus.PUBLISHED) return;
      await this.notifications.tell(await this.savedBy(property.id), {
        key: `saved-price:${property.id}`,
        text: `${capital(theHome(property))} you saved is now ${nairaFromKobo(now * 100)}, ${now < was ? 'down' : 'up'} from ${nairaFromKobo(was * 100)}.`,
        link: { label: 'See the home', href: homePage(property.id) },
        setting: 'savedHomeChanged',
        again: true,
      });
    });
  }

  // ─── Helpers ─────────────────────────────────────────────

  private feeBack(v: Viewing) {
    return v.refundedAt && v.feeKobo > 0 ? ` You'll get your ${nairaFromKobo(v.feeKobo)} back.` : '';
  }

  private answerBy(v: Viewing) {
    return v.tenantAnswerBy ? ` Answer by ${whenInLagos(v.tenantAnswerBy)}.` : '';
  }

  /** `name` is null for TuCasa, whose staff aren't named to tenants. */
  private async sender(userId: string, unknown = 'The landlord'): Promise<{ name: string | null; called: string }> {
    const u = await this.ds.getRepository(Users).findOne({ where: { id: userId } });
    if (u?.role === Role.ADMIN) return { name: null, called: 'TuCasa' };
    const name = personName(u);
    return { name, called: name ?? unknown };
  }

  private booking(id: string) {
    return this.ds.getRepository(Booking).findOneOrFail({ where: { id }, relations: ['property'] });
  }

  private async savedBy(propertyId: string) {
    const rows = await this.ds.getRepository(Wishlist).find({ where: { propertyId }, select: { id: true, userId: true } });
    return rows.map((r) => r.userId);
  }

  private eachBooking(
    what: string,
    ids: string[],
    notice: (b: Booking) => Parameters<NotificationsService['tell']>[1],
  ) {
    return this.quietly(what, async () => {
      if (!ids.length) return;
      const rows = await this.ds.getRepository(Booking).find({ where: { id: In(ids) }, relations: ['property'] });
      for (const b of rows) await this.notifications.tell(b.userId, notice(b));
    });
  }

  private aboutViewing(
    id: string,
    notice: (v: Viewing, host: { name: string | null; called: string }) => Parameters<NotificationsService['tell']>[1],
  ) {
    return this.quietly('inspection', async () => {
      const v = await this.ds.getRepository(Viewing).findOneOrFail({ where: { id }, relations: ['property'] });
      await this.notifications.tell(v.tenantId, notice(v, await this.sender(v.hostUserId)));
    });
  }

  /** `page` comes after the inspections page, which is at another address for agents. */
  private aboutShowing(id: string, page: string, notice: (v: Viewing, tenant: string) => { key: string; text: string; label: string }) {
    return this.quietly('showing', async () => {
      const v = await this.ds.getRepository(Viewing).findOneOrFail({ where: { id }, relations: ['property', 'tenant'] });
      const host = await this.ds.getRepository(Users).findOneOrFail({ where: { id: v.hostUserId }, select: { id: true, role: true } });
      const { key, text, label } = notice(v, v.tenant.firstName || v.tenant.name || 'A tenant');
      const href = `${host.role === Role.AGENT ? '' : '/landlord'}/viewings${page}`;
      await this.notifications.tell(host.id, { key, text: capital(text), link: { label, href }, hosts: true });
    });
  }

  private async quietly(what: string, work: () => Promise<void>): Promise<void> {
    try {
      await work();
    } catch (err) {
      this.logger.error(`Could not tell the tenant (${what}): ${(err as Error).message}`);
    }
  }
}
