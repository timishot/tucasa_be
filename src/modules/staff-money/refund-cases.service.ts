import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, IsNull, Not } from 'typeorm';
import { Users } from '@database/entities';
import { Refund, RefundStatus } from '@entities/payments';
import { BookingStatus } from '@entities/booking/booking.entity';
import { RefundCase, type DeclineReason, type RefundCaseKind } from '@entities/staff/refund-case.entity';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { nairaFromKobo as naira, personName } from '@/common/utils/format';
import type { UploadedDocument } from '@/common/utils/file-type';
import { ApprovalsService } from '@/modules/approvals/approvals.service';
import { startOfDay, dayOf } from '@/modules/booking/tenancy';
import { MinioService } from '@/modules/minio/minio.service';
import { PrivatePhotosService } from '@/modules/minio/private-photos.service';
import { NotificationsService } from '@/modules/notifications/notifications.service';
import { theHome } from '@/modules/notifications/notification-words';
import { CautionService } from '@/modules/refunds/caution.service';
import { RefundsService } from '@/modules/refunds/refunds.service';
import { covers } from '@/modules/staff/staff-powers';
import { StaffService } from '@/modules/staff/staff.service';
import { ViewingHostsService } from '@/modules/viewings/viewing-hosts.service';
import { ViewingMoneyService } from '@/modules/viewings/viewing-money.service';
import { ViewingFlagsService } from '@/modules/viewings/viewing-flags.service';
import { MoneyGateService } from './money-gate.service';
import { assertNoneBack, first, paidBooking, type PaidBooking } from './paid-booking';
import type { DecideRefundDto, OpenRefundCaseDto } from './staff-money.dto';

const HOUR = 3_600_000;
const REPLY_DAYS = 7;
const OPEN = ['to_decide', 'waiting'] as const;

export const KIND_WORDS: Record<RefundCaseKind, string> = {
  not_as_listed: 'Home not as listed',
  cant_move_in: "Couldn't move in",
  charged_outside: 'Asked to pay outside TuCasa',
  other: 'Something else',
};
const DECLINE_WORDS: Record<DeclineReason, string> = {
  too_late: 'Asked after 48 hours',
  fixed: 'The landlord fixed it',
  no_proof: 'Not enough proof',
  not_covered: 'Not covered',
};

interface SendArgs {
  caseId: string;
}

/** Tenants who want money back after paying. Support opens a case, Finance decides. */
@Injectable()
export class RefundCasesService {
  constructor(
    private readonly ds: DataSource,
    private readonly gate: MoneyGateService,
    private readonly approvals: ApprovalsService,
    private readonly staff: StaffService,
    private readonly refunds: RefundsService,
    private readonly caution: CautionService,
    private readonly flagged: ViewingFlagsService,
    private readonly hosts: ViewingHostsService,
    private readonly viewingMoney: ViewingMoneyService,
    private readonly notifications: NotificationsService,
    private readonly photos: PrivatePhotosService,
    private readonly files: MinioService,
  ) {
    gate.handle('case', {
      send: (args, by, approvedBy) => this.send(args as SendArgs, by, approvedBy),
      waiting: async (args) => void (await this.repo().update(args.caseId, { status: 'waiting' })),
      // Back to Finance, with what they'd picked still there.
      drop: async (args) => void (await this.repo().update(args.caseId, { status: 'to_decide', decidedAt: null, decidedById: null })),
    });
  }

  private repo() {
    return this.ds.getRepository(RefundCase);
  }

  async open(me: StaffMember, dto: OpenRefundCaseDto, files: UploadedDocument[]) {
    const paid = await paidBooking(this.ds.manager, dto.bookingId);
    if (!covers(me, paid.zoneId)) throw await this.staff.notYourZone(me, paid.zoneId, paid.home);
    if (!paid.payment || paid.booking.status !== BookingStatus.COMPLETED) throw new BadRequestException("This booking hasn't been paid for, so there's nothing to refund");
    if (await this.repo().existsBy({ bookingId: dto.bookingId, status: In([...OPEN]) })) throw new ConflictException({ code: 'ALREADY_OPEN', message: 'This booking already has an open refund case.' });
    const kept = await this.photos.keep(`refunds/${dto.bookingId}`, files);
    const { id } = await this.repo().save(
      this.repo().create({ bookingId: dto.bookingId, paymentId: paid.payment.id, tenantId: paid.booking.userId, kind: dto.kind, says: dto.says.trim(), photos: kept, openedById: me.userId }),
    );
    const c = await this.find(id);
    await this.staff.log(me, { did: `Opened refund case ${c.reference} and sent it to Finance`, itemType: 'refund_case', itemId: id, item: c.reference, why: KIND_WORDS[dto.kind], zoneId: paid.zoneId });
    void this.hosts.tellOwners(paid.booking.propertyId, `${paid.tenant} asked for a refund`, [
      `${paid.tenant} told us something went wrong with ${theHome(paid.booking.property)}: ${KIND_WORDS[dto.kind].toLowerCase()}. We're looking into it.`,
      "Your payout for this booking waits until we've decided. If you'd like to tell us your side, reply to this email.",
    ]);
    return this.one(me, id);
  }

  async list(zones: string[] | null) {
    const qb = this.repo()
      .createQueryBuilder('c')
      .innerJoinAndSelect('c.booking', 'b')
      .innerJoinAndSelect('b.user', 'u')
      .innerJoinAndSelect('b.property', 'p')
      .innerJoinAndSelect('c.payment', 'pay')
      .orderBy('c.createdAt', 'DESC');
    if (zones) qb.where('p.zoneId IN (:...zones)', { zones });
    return (await qb.getMany()).map((c) => ({
      id: c.id,
      reference: c.reference,
      status: c.status,
      outcome: c.outcome,
      kind: KIND_WORDS[c.kind],
      amountKobo: c.amountKobo != null ? Number(c.amountKobo) : null,
      paidKobo: Number(c.payment!.amountKobo),
      tenant: personName(c.booking!.user),
      booking: { id: c.bookingId, reference: c.booking!.bookingReference },
      home: theHome(c.booking!.property),
      askedAt: c.createdAt,
      decidedAt: c.decidedAt,
    }));
  }

  private async find(id: string) {
    const c = await this.repo().findOneBy({ id });
    if (!c) throw new NotFoundException('Refund case not found');
    return c;
  }

  async one(me: StaffMember, id: string) {
    const c = await this.find(id);
    const paid = await paidBooking(this.ds.manager, c.bookingId, c.paymentId);
    const landlord = paid.booking.property?.landlord;
    const movedIn = startOfDay(dayOf(paid.booking.moveInDate));
    const hours = Math.round((c.createdAt.getTime() - movedIn.getTime()) / HOUR);
    const [openedBy, decidedBy, photos, approval, history] = await Promise.all([
      this.staff.person(c.openedById),
      this.staff.person(c.decidedById),
      this.photos.links(c.photos),
      this.approvals.latestFor(me, 'refund', id),
      this.staff.history('refund_case', id),
    ]);
    return {
      id,
      reference: c.reference,
      status: c.status,
      kind: c.kind,
      kindWords: KIND_WORDS[c.kind],
      says: c.says,
      photos,
      askedAt: c.createdAt,
      landlordSays: c.landlordSays,
      landlordSaidAt: c.landlordSaidAt,
      outcome: c.outcome,
      amountKobo: c.amountKobo != null ? Number(c.amountKobo) : null,
      takeDown: c.takeDown,
      declineReason: c.declineReason ? DECLINE_WORDS[c.declineReason] : null,
      message: c.message,
      openedBy: openedBy ? personName(openedBy.user) : null,
      decidedBy: decidedBy ? personName(decidedBy.user) : null,
      decidedAt: c.decidedAt,
      /** They have 7 days to come back to us after a no. */
      canReopen: c.status === 'declined' && !!c.decidedAt && Date.now() - c.decidedAt.getTime() < REPLY_DAYS * 24 * HOUR && paid.booking.status === BookingStatus.COMPLETED,
      tenant: { id: c.tenantId, name: paid.tenant, email: paid.booking.user?.email ?? null, phone: paid.booking.user?.phoneNumber ?? null },
      landlord: landlord ? { id: landlord.id, name: paid.landlord, email: landlord.user?.email ?? null, phone: landlord.user?.phoneNumber ?? null } : null,
      booking: { id: c.bookingId, reference: paid.booking.bookingReference, moveInDate: dayOf(paid.booking.moveInDate) },
      home: { id: paid.booking.propertyId, name: paid.home },
      paymentId: c.paymentId,
      money: paid.money,
      checks: [
        { ok: hours <= 48, text: hours <= 0 ? 'Reported before the move-in day' : hours <= 48 ? `Reported within ${hours} hours of the move-in day, inside 48 hours` : `Reported ${Math.round(hours / 24)} days after the move-in day, later than 48 hours` },
        { ok: true, text: 'Paid through TuCasa' },
        { ok: paid.money.sentKobo === 0, text: paid.money.sentKobo === 0 ? "The landlord hasn't been paid yet" : `${naira(paid.money.sentKobo)} has already gone to the landlord or agent` },
        ...(c.landlordSays ? [{ ok: null, text: `${first(paid.landlord)} answered` }] : [{ ok: null, text: `${first(paid.landlord)} hasn't answered yet` }]),
      ],
      approval,
      history,
    };
  }

  async landlordSays(me: StaffMember, id: string, text: string) {
    const c = await this.find(id);
    if (c.status !== 'to_decide') throw new ConflictException({ code: 'ALREADY_DECIDED', message: 'This case is already decided.' });
    await this.repo().update(id, { landlordSays: text.trim(), landlordSaidAt: new Date() });
    await this.staff.log(me, { did: `Added what the landlord says to ${c.reference}`, itemType: 'refund_case', itemId: id, item: c.reference });
    return this.one(me, id);
  }

  async addPhotos(me: StaffMember, id: string, files: UploadedDocument[]) {
    const c = await this.find(id);
    if (!files.length) throw new BadRequestException('Pick at least one photo');
    if (c.photos.length + files.length > 12) throw new BadRequestException('A case can have up to 12 photos');
    const kept = await this.photos.keep(`refunds/${c.bookingId}`, files);
    await this.repo().update(id, { photos: [...c.photos, ...kept] });
    await this.staff.log(me, { did: `Added ${kept.length} ${kept.length === 1 ? 'photo' : 'photos'} to ${c.reference}`, itemType: 'refund_case', itemId: id, item: c.reference });
    return this.one(me, id);
  }

  async decide(me: StaffMember, id: string, dto: DecideRefundDto) {
    const c = await this.find(id);
    if (c.status !== 'to_decide') throw new ConflictException({ code: 'ALREADY_DECIDED', message: c.status === 'waiting' ? 'This is waiting for a second person.' : 'This case is already decided.' });
    const paid = await paidBooking(this.ds.manager, c.bookingId);
    const message = dto.message.trim();
    if (dto.outcome === 'decline') {
      if (!dto.declineReason) throw new BadRequestException('Pick why');
      const { affected } = await this.repo().update({ id, status: 'to_decide', decidedAt: IsNull() }, { status: 'declined', outcome: null, amountKobo: null, takeDown: false, declineReason: dto.declineReason, message, decidedById: me.userId, decidedAt: new Date() });
      if (!affected) throw new ConflictException({ code: 'ALREADY_DECIDED', message: 'Someone else is deciding this right now.' });
      await this.staff.log(me, { did: `Declined refund ${c.reference}`, itemType: 'refund_case', itemId: id, item: c.reference, why: `${DECLINE_WORDS[dto.declineReason]}. ${message}`, zoneId: paid.zoneId });
      void this.tellBoth(paid, `We can't refund ${theHome(paid.booking.property)}. ${message} If anything else is wrong, tell us within ${REPLY_DAYS} days.`, 'We looked into the refund request', [
        `We didn't refund ${paid.tenant}, so your payout for ${theHome(paid.booking.property)} goes ahead.`,
        message,
      ]);
      return this.one(me, id);
    }

    const part = dto.outcome === 'part';
    const from = dto.from ?? 'rent';
    const amountKobo = part ? (from === 'fee' ? paid.money.feeKobo : (dto.amountKobo ?? 0)) : paid.money.paidKobo;
    if (!part) assertNoneBack(paid);
    if (part && !amountKobo) throw new BadRequestException('Say how much goes back');
    if (part && from === 'rent' && amountKobo > paid.money.landlordHeldKobo)
      throw new BadRequestException(paid.money.landlordHeldKobo ? `The most you can give back from ${first(paid.landlord)}'s payout is ${naira(paid.money.landlordHeldKobo)}` : `${first(paid.landlord)} has already been paid, so only the service fee can go back in part`);
    // Only one decision gets through, however many people press at once.
    const claimed = await this.repo().update({ id, status: 'to_decide', decidedAt: IsNull() }, { outcome: part ? 'part' : 'full', amountKobo: String(amountKobo), takeDown: !!dto.takeDown, message, declineReason: null, decidedById: me.userId, decidedAt: new Date(), takenFrom: part ? from : null });
    if (!claimed.affected) throw new ConflictException({ code: 'ALREADY_DECIDED', message: 'Someone else is deciding this right now.' });
    const before = await this.ds.getRepository(Refund).find({ where: { paymentId: c.paymentId, takenFrom: Not(IsNull()), status: In([RefundStatus.PROCESSING, RefundStatus.SUCCESS]) } });

    const back = `${naira(amountKobo)}${part ? '' : ', in full'}`;
    const outcome = await this.gate
      .run(me, {
        kind: 'case',
        args: { caseId: id } satisfies SendArgs,
        amountKobo,
        beforeKobo: before.reduce((t, r) => t + Number(r.amountKobo), 0),
        title: `Refund ${c.reference}`,
        reason: message,
        itemType: 'refund_case',
        itemId: id,
        item: c.reference,
        zoneId: paid.zoneId,
        detail: {
          groups: [
            { title: 'Refund', rows: [['Tenant', paid.tenant], ['Booking', paid.booking.bookingReference], ['Home', paid.home], ['Landlord', paid.landlord], ['What happened', KIND_WORDS[c.kind]]] },
            { title: 'Money', rows: moneyRows(paid, amountKobo, back, part ? from : null) },
          ],
          approve: { title: `Approve ${naira(amountKobo)} to ${first(paid.tenant)}?`, text: "The money goes back the way it was paid, straight away. You can't undo a refund once it's sent.", action: 'Approve refund' },
          back: { title: 'Send this refund back?', text: 'No money moves. Finance sees your reason and can decide again.' },
          meanwhile: `${first(paid.landlord)}'s payout stays on hold until it's decided.`,
          done: `${naira(amountKobo)} is on its way back to ${paid.tenant}.`,
          href: `/payments/refunds/${id}`,
        },
      })
      .catch(async (err) => {
        await this.repo().update({ id, status: 'to_decide' }, { decidedById: null, decidedAt: null });
        throw err;
      });
    if (outcome === 'sent') await this.staff.log(me, { did: `${part ? 'Sent a part refund' : 'Approved a full refund'}, ${naira(amountKobo)}, for ${c.reference}`, itemType: 'refund_case', itemId: id, item: c.reference, why: message, zoneId: paid.zoneId });
    return this.one(me, id);
  }

  private async send({ caseId }: SendArgs, by: string, approvedBy: string) {
    const c = await this.find(caseId);
    const paid = await paidBooking(this.ds.manager, c.bookingId);
    const kobo = Number(c.amountKobo);
    const reason = `${c.reference}: ${KIND_WORDS[c.kind]}`;
    const refund =
      c.outcome === 'part'
        ? await this.caution.partBack({ paymentId: c.paymentId, kobo, from: c.takenFrom!, by, approvedBy, reason })
        : await this.refunds.refundPayment(c.paymentId, by, { method: 'paystack', reason }, { approvedBy });
    await this.repo().update(c.id, { status: 'sent', refundId: refund.id });
    if (c.outcome === 'full') await this.viewingMoney.cancelForBooking(c.bookingId, 'landlord').catch(() => undefined);
    if (c.takeDown) {
      const admin = await this.ds.getRepository(Users).findOneByOrFail({ id: approvedBy });
      await this.flagged.takeDown(admin, paid.booking.propertyId, `${c.reference}: ${c.message}`);
    }
    void this.tellBoth(
      paid,
      // A full refund already has its own "on its way back" notice.
      c.outcome === 'full' ? `We looked into it and you get all your money back. ${c.message}` : `${naira(kobo)} for ${theHome(paid.booking.property)} is on its way back to you. ${c.message}`,
      c.outcome === 'full' ? `We refunded ${paid.tenant}` : `We gave ${paid.tenant} part of their money back`,
      c.outcome === 'full'
        ? [`We sent ${paid.tenant} their money back for ${theHome(paid.booking.property)}, so the booking is cancelled${paid.money.sentKobo ? ' and what we paid you for it has to come back. We will be in touch about that' : " and its payout won't be sent"}.`, c.message!]
        : [c.takenFrom === 'rent' ? `${naira(kobo)} came out of your payout. The booking goes on, and the rest is sent to you as normal.` : 'It came out of our own fee, so your payout stays the same. The booking goes on.', c.message!],
    );
  }

  /** The tenant came back within 7 days of a no. */
  async reopen(me: StaffMember, id: string) {
    const c = await this.one(me, id);
    if (!c.canReopen) throw new ConflictException({ code: 'TOO_LATE', message: 'This case can only be opened again within 7 days.' });
    await this.repo().update(id, { status: 'to_decide', decidedAt: null, decidedById: null });
    await this.staff.log(me, { did: `Opened ${c.reference} again`, itemType: 'refund_case', itemId: id, item: c.reference });
    return this.one(me, id);
  }

  private async tellBoth(paid: PaidBooking, toTenant: string, subject: string, toLandlord: string[]) {
    await this.notifications.tell(paid.booking.userId, { key: `refund-case:${paid.booking.id}:${Date.now()}`, text: toTenant, link: { label: 'See your booking', href: `/tenant/booking/confirmation/${paid.booking.id}` } });
    await this.hosts.tellOwners(paid.booking.propertyId, subject, toLandlord);
  }
}

function moneyRows(paid: PaidBooking, kobo: number, back: string, from: 'fee' | 'rent' | null): [string, string][] {
  const them = first(paid.landlord);
  const rows: [string, string][] = [
    [`${first(paid.tenant)} paid`, naira(paid.money.paidKobo)],
    ['Refund', back],
  ];
  if (from !== 'fee') rows.push([`From ${them}'s held payout`, naira(from === 'rent' ? kobo : paid.money.heldKobo)]);
  if (!from && paid.money.sentKobo) rows.push(['Already paid out, to get back', naira(paid.money.sentKobo)]);
  if (from !== 'rent') rows.push(['TuCasa service fee returned', naira(paid.money.feeKobo)]);
  return rows;
}
