import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In, IsNull } from 'typeorm';
import { Role, Users } from '@database/entities';
import { Agreement, type AgreementTerms } from '@entities/agreement/agreement.entity';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { Refund } from '@entities/payments';
import { Property } from '@entities/property/property.entity';
import { Renewal } from '@entities/renewal/renewal.entity';
import { agentSiteUrl, siteUrl } from '@/common/utils/site';
import { HomePeopleService, homeView, roleAt } from '@/modules/agents/home-people.service';
import { stayMonths, stayOf } from '@/modules/booking/tenancy';
import { MailService } from '@/modules/mail/mail.service';
import { theHome, whenInLagos } from '@/modules/notifications/notification-words';
import { homeFees } from '@/modules/payments/home-fees';
import { agreementPdf } from './agreement-pdf';
import { filledSections, houseRules, longDay, pageSection, pageTitle, type AgreementPage } from './agreement-text';
import { WordingService } from './wording.service';

/**
 * to_agree: the landlord said yes and the tenant hasn't ticked it. agreed: ticked, not paid.
 * in_force: paid. ended: the stay is over. cancelled: paid, then cancelled. closed: never paid for.
 */
export type AgreementState = 'to_agree' | 'agreed' | 'in_force' | 'ended' | 'cancelled' | 'closed';

interface Found {
  agreement: Agreement;
  /** The first year's booking. */
  first: Booking;
  pages: AgreementPage[];
  state: AgreementState;
}

/** The agreement of each stay: filled in at the landlord's yes, ticked by the tenant, in force once they pay. */
@Injectable()
export class AgreementsService {
  private readonly logger = new Logger(AgreementsService.name);

  constructor(
    private readonly ds: DataSource,
    private readonly people: HomePeopleService,
    private readonly wording: WordingService,
    private readonly mail: MailService,
  ) {}

  // ─── The yes ─────────────────────────────────────────────

  /** Fills in this booking's agreement. Refuses while the landlord hasn't agreed to the wording in use. */
  async prepare(booking: Booking, byUserId: string): Promise<Omit<Agreement, 'id' | 'createdAt'>> {
    const home = await this.ds.getRepository(Property).findOneOrFail({
      where: { id: booking.propertyId },
      relations: ['landlord', 'rulesPreferences', 'rentalConditions', 'rentalConditions.customFees'],
    });
    const accepted = await this.wording.mustHaveAgreed(home.landlordId, byUserId);
    const tenant = await this.ds.getRepository(Users).findOneOrFail({ where: { id: booking.userId } });
    const people = await this.people.at(home.id, tenant);
    const { from, to } = stayOf({ moveInDate: booking.moveInDate, property: home });
    const { fees, cautionKobo } = homeFees(home.rentalConditions);
    const terms: AgreementTerms = {
      landlord: people.landlord.name ?? 'The landlord',
      tenant: people.tenant.name ?? 'The tenant',
      agent: people.agent?.name ?? null,
      home: { listingType: home.listingType ?? null, lga: home.lga ?? null, state: home.state ?? null },
      address: fullAddress(home),
      from,
      to,
      months: stayMonths(home),
      rentKobo: Math.round((Number(home.price) || 0) * 100),
      fees,
      cautionKobo,
      rules: houseRules(home.rulesPreferences),
    };
    return { bookingId: booking.id, version: accepted.version, terms, landlordAgreedAt: accepted.agreedAt, tenantAgreedAt: null, inForceAt: null };
  }

  /** Locks it, together with the yes. */
  async save(em: EntityManager, filled: Awaited<ReturnType<AgreementsService['prepare']>>) {
    await em.upsert(Agreement, filled, ['bookingId']);
  }

  // ─── Paying ──────────────────────────────────────────────

  /** What was agreed for a booking about to be paid. Null for a yes from before TuCasa had agreements. */
  async toPayFor(bookingId: string): Promise<AgreementTerms | null> {
    const a = await this.ds.getRepository(Agreement).findOne({ where: { bookingId } });
    if (a && !a.tenantAgreedAt) throw new BadRequestException({ statusCode: 400, code: 'AGREEMENT_NEEDED', message: 'Read and agree to the tenancy agreement before you pay' });
    return a?.terms ?? null;
  }

  /** The payment went through. Runs inside the payment's own transaction. */
  async start(em: EntityManager, bookingId: string, paidAt: Date): Promise<AgreementTerms | null> {
    await em.update(Agreement, { bookingId, inForceAt: IsNull() }, { inForceAt: paidAt });
    return (await em.findOne(Agreement, { where: { bookingId } }))?.terms ?? null;
  }

  /** Sends both sides a copy: when it starts, and again when a year is added. Never throws. */
  async sendCopies(bookingId: string): Promise<void> {
    try {
      const found = await this.find(bookingId);
      if (!found) return;
      const { first, pages, agreement } = found;
      const people = await this.people.at(first.propertyId, first.user);
      const home = theHome(first.property);
      const added = pages.at(-1);
      const pdf = { filename: fileName(first), content: await this.pdfOf(found) };
      const subject = added ? `Your agreement now has a ${pageTitle(added)}` : 'Your tenancy agreement';
      const lines = [
        added ? `It adds the new dates and rent for ${home}. Everything else stays the same.` : `Your agreement for ${home} started when ${agreement.terms.tenant} paid.`,
        'The full agreement is attached. You can also read it on TuCasa any time.',
      ];
      const sites = [
        { to: people.tenant, url: `${siteUrl()}/tenant/agreement/${first.id}` },
        { to: people.landlord, url: `${siteUrl()}/landlord/agreement/${first.id}` },
        ...(people.agent ? [{ to: people.agent, url: `${agentSiteUrl()}/agreement/${first.id}` }] : []),
      ];
      for (const s of sites) {
        await this.mail
          .sendAgentNotice(s.to.email, subject, lines, { url: s.url, label: 'See the agreement' }, [pdf])
          .catch((err) => this.logger.error(`Agreement copy for ${bookingId} not sent: ${err.message}`));
      }
    } catch (err) {
      this.logger.error(`Agreement copies for ${bookingId} not sent: ${(err as Error).message}`);
    }
  }

  // ─── Reading and agreeing ────────────────────────────────

  async open(user: Users, bookingId: string) {
    const found = await this.load(user, bookingId);
    const { agreement: a, first, pages, state, viewer } = found;
    const { wording } = await this.wording.version(a.version);
    const showAddress = inForce(state);
    return {
      bookingId: first.id,
      reference: first.bookingReference,
      viewer,
      state,
      home: { ...homeView(first.property), ...a.terms.home },
      version: a.version,
      terms: { ...a.terms, address: showAddress ? a.terms.address : null },
      landlordAgreedAt: a.landlordAgreedAt,
      tenantAgreedAt: a.tenantAgreedAt,
      inForceAt: a.inForceAt,
      cancelled: state === 'cancelled' ? { at: first.cancelledAt, byTenant: await this.cancelledByTenant(first) } : null,
      pages,
      sections: [...filledSections(wording, a.terms, showAddress), ...pages.map((p) => pageSection(p, a.terms.months))],
    };
  }

  async agree(user: Users, bookingId: string) {
    const { agreement, viewer, state } = await this.load(user, bookingId);
    if (viewer !== 'tenant') throw new NotFoundException('Booking not found');
    if (state === 'to_agree') await this.ds.getRepository(Agreement).update({ id: agreement.id, tenantAgreedAt: IsNull() }, { tenantAgreedAt: new Date() });
    else if (state !== 'agreed') throw new ConflictException(inForce(state) ? "You've already agreed and paid" : 'This approval has ended, so there is nothing to agree to');
    return this.open(user, bookingId);
  }

  async pdf(user: Users, bookingId: string) {
    const found = await this.load(user, bookingId);
    return { name: fileName(found.first), file: await this.pdfOf(found) };
  }

  // ─── Helpers ─────────────────────────────────────────────

  private async pdfOf({ agreement: a, first, pages, state }: Found): Promise<Buffer> {
    const { wording } = await this.wording.version(a.version);
    const { landlord, tenant, agent, months } = a.terms;
    const notice: Partial<Record<AgreementState, string>> = {
      cancelled: first.cancelledAt ? `Cancelled on ${dayInLagos(first.cancelledAt)}. This agreement isn't in force.` : "Cancelled. This agreement isn't in force.",
      ended: 'This tenancy has ended.',
      to_agree: "Not in force. It starts when the tenant agrees and pays.",
      agreed: 'Not in force. It starts when the tenant pays.',
      closed: "Not in force. The tenant didn't pay for this home.",
    };
    return agreementPdf({
      reference: first.bookingReference,
      parties: `Between ${landlord}, the landlord, and ${tenant}, the tenant.${agent ? ` Agent: ${agent}.` : ''}`,
      notice: notice[state] ?? null,
      sections: [...filledSections(wording, a.terms, inForce(state)), ...pages.map((p) => pageSection(p, months))],
      signatures: [
        `${landlord}: agreed to version ${a.version} of TuCasa's standard agreement on ${momentInLagos(a.landlordAgreedAt)}.`,
        a.tenantAgreedAt ? `${tenant}: agreed on ${momentInLagos(a.tenantAgreedAt)}.` : `${tenant}: not agreed yet.`,
        ...pages.filter((p) => p.agreedAt).map((p) => `${tenant}: agreed to the ${pageTitle(p)} on ${momentInLagos(p.agreedAt!)}.`),
      ],
      version: a.version,
    });
  }

  private async load(user: Users, bookingId: string) {
    const found = await this.find(bookingId);
    const viewer = found && roleAt(user, await this.people.at(found.first.propertyId, found.first.user));
    // Someone who used to look after the home, or never did, can't tell it exists.
    if (!viewer || (viewer === 'staff' && user.role !== Role.ADMIN)) throw new NotFoundException({ statusCode: 404, code: 'NO_AGREEMENT', message: "This booking doesn't have a TuCasa agreement" });
    return { ...found, viewer };
  }

  /** The agreement of the stay this booking is a year of. */
  private async find(bookingId: string): Promise<Found | null> {
    const bookings = this.ds.getRepository(Booking);
    const relations = ['property', 'user'];
    let first = await bookings.findOne({ where: { id: bookingId }, relations });
    for (let i = 0; first?.renewedFromId && i < 50; i++) first = await bookings.findOne({ where: { id: first.renewedFromId }, relations });
    const agreement = first && (await this.ds.getRepository(Agreement).findOne({ where: { bookingId: first.id } }));
    if (!first || !agreement) return null;

    const pages: AgreementPage[] = [];
    let last = first;
    for (let i = 0; i < 50; i++) {
      const next = await bookings.findOne({ where: { renewedFromId: last.id, status: In([BookingStatus.COMPLETED, BookingStatus.EXPIRED]) }, relations });
      if (!next) break;
      const renewal = await this.ds.getRepository(Renewal).findOne({ where: { newBookingId: next.id } });
      pages.push({ bookingId: next.id, ...stayOf(next), rentKobo: (next.agreedRent ?? 0) * 100, agreedAt: renewal?.agreedAt ?? null });
      last = next;
    }
    return { agreement, first, pages, state: stateOf(agreement, first, last) };
  }

  private async cancelledByTenant(b: Booking) {
    const refund = await this.ds.getRepository(Refund).findOne({ where: { bookingId: b.id, forCaution: false }, order: { createdAt: 'ASC' } });
    return refund?.requestedBy === b.userId;
  }
}

const inForce = (s: AgreementState) => s === 'in_force' || s === 'ended';

function stateOf(a: Agreement, first: Booking, last: Booking, now = new Date()): AgreementState {
  if (a.inForceAt) {
    if (first.status === BookingStatus.CANCELLED) return 'cancelled';
    return last.status === BookingStatus.COMPLETED ? 'in_force' : 'ended';
  }
  const open = first.status === BookingStatus.CONFIRMED && (!first.paymentWindowExpiresAt || first.paymentWindowExpiresAt > now);
  if (!open) return 'closed';
  return a.tenantAgreedAt ? 'agreed' : 'to_agree';
}

const fileName = (b: Booking) => `tucasa-agreement-${b.bookingReference}.pdf`;
const dayInLagos = (d: Date) => longDay(new Date(d.getTime() + 3_600_000).toISOString());
/** "14 December 2026, 9:42am" */
const momentInLagos = (d: Date) => `${dayInLagos(d)}, ${whenInLagos(d).split(', ').at(-1)}`;

/** Street, area and state, without saying the same thing twice. */
function fullAddress(p: Property): string {
  const parts: string[] = [];
  for (const part of [p.flat, p.address || p.street, p.lga, p.state]) {
    const text = part?.trim();
    if (text && !parts.some((x) => x.toLowerCase().includes(text.toLowerCase()))) parts.push(text);
  }
  return parts.join(', ');
}
