import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Users } from '@database/entities';
import { Landlord } from '@entities/landlord/landlord.entity';
import { AgentProfile, AgentStatus } from '@entities/agent/agent-profile.entity';
import { AgentAssignment, AssignmentStatus } from '@entities/agent/agent-assignment.entity';
import { AgentRequest } from '@entities/agent/agent-request.entity';
import { Property } from '@entities/property/property.entity';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { PaymentAllocation } from '@entities/payments';
import { MailService } from '@/modules/mail/mail.service';
import { longDay } from '@/modules/agreements/agreement-text';
import { theHome } from '@/modules/notifications/notification-words';
import { agentPortalUrl, landlordName, nameOf, siteUrl } from './agent-words';

const lower = (s: string) => `${s.charAt(0).toLowerCase()}${s.slice(1)}`;

/** Tells agents, landlords and tenants what happened. A message that can't be sent never stops what caused it. */
@Injectable()
export class AgentNoticesService {
  private readonly logger = new Logger(AgentNoticesService.name);

  constructor(
    @InjectRepository(AgentProfile) private readonly agentRepo: Repository<AgentProfile>,
    @InjectRepository(AgentAssignment) private readonly assignmentRepo: Repository<AgentAssignment>,
    @InjectRepository(Landlord) private readonly landlordRepo: Repository<Landlord>,
    @InjectRepository(Property) private readonly propertyRepo: Repository<Property>,
    @InjectRepository(Booking) private readonly bookingRepo: Repository<Booking>,
    @InjectRepository(PaymentAllocation) private readonly allocationRepo: Repository<PaymentAllocation>,
    private readonly mail: MailService,
  ) {}

  /** Never throws: a failed email must not fail the action that caused it. */
  notify(
    to: string | null | undefined,
    subject: string,
    paragraphs: string[],
    link?: { url: string; label: string },
    kind?: string,
  ) {
    if (!to) return;
    this.mail
      .sendAgentNotice(to, subject, paragraphs, link, undefined, false, kind)
      .catch((err) => this.logger.warn(`Notice "${subject}" to ${to} failed: ${err?.message ?? err}`));
  }

  private async loadAssignment(id: string) {
    return this.assignmentRepo.findOne({
      where: { id },
      relations: ['agent', 'agent.user', 'landlord', 'landlord.user'],
    });
  }

  private landlordAgentsLink() {
    return { url: `${siteUrl()}/landlord/agents`, label: 'See your agents' };
  }

  private portalLink(label = 'Open the agent portal') {
    return { url: agentPortalUrl(), label };
  }

  async notifyAssigned(assignmentId: string) {
    try {
      const a = await this.loadAssignment(assignmentId);
      if (!a?.agent) return;
      const landlord = landlordName(a.landlord);
      const agent = nameOf(a.agent.user);
      this.notify(
        a.agent.user?.email,
        `You now look after ${landlord}'s properties`,
        [
          `TuCasa has assigned you to ${landlord}. You earn ${a.commissionPct}% of the rent on bookings you accept for them.`,
        ],
        this.portalLink(),
      );
      this.notify(
        a.landlord?.user?.email,
        `${agent} is your TuCasa caretaker`,
        [
          `TuCasa has assigned ${agent} to look after your properties. They earn ${a.commissionPct}% of the rent on bookings they accept, paid out of that rent.`,
          'You can change what they can do, or remove them, from your Agents page.',
        ],
        this.landlordAgentsLink(),
      );
    } catch (err) {
      this.logger.warn(`notifyAssigned failed: ${(err as Error).message}`);
    }
  }

  async notifyEnded(assignmentId: string) {
    try {
      const a = await this.loadAssignment(assignmentId);
      if (!a?.agent) return;
      const landlord = landlordName(a.landlord);
      this.notify(a.agent.user?.email, `You no longer look after ${landlord}'s properties`, [
        `Your work for ${landlord} has ended. Commission you already earned is still paid to you. Inspections still to come are now shown by someone else.`,
      ]);
    } catch (err) {
      this.logger.warn(`notifyEnded failed: ${(err as Error).message}`);
    }
  }

  async notifyShareChanged(assignmentId: string, was: number) {
    const a = await this.loadAssignment(assignmentId);
    if (!a?.agent) return;
    this.notify(
      a.agent.user?.email,
      `Your share with ${landlordName(a.landlord)} has changed`,
      [`It was ${was}% of the rent and is now ${a.commissionPct}%. Requests you already accepted keep the share they had.`],
      { url: `${agentPortalUrl()}/properties`, label: 'See your homes' },
    );
  }

  /** The landlord changed whether their agent lists homes, or who checks them first. */
  async notifyListingChanged(assignmentId: string) {
    const a = await this.loadAssignment(assignmentId);
    if (!a?.agent) return;
    const name = landlordName(a.landlord);
    const [subject, line] = !a.permissions.listings
      ? [`You can no longer list homes for ${name}`, 'Drafts you started moved to them. You can still do the rest of your work for them.']
      : a.checksListings
        ? [`You can list homes for ${name}`, 'New homes you list go to them before TuCasa. Homes already with TuCasa stay there.']
        : [`You can send homes for ${name} straight to TuCasa`, 'They are told each time you send one, and can pull it back until TuCasa decides.'];
    this.notify(a.agent.user?.email, subject, [line], { url: `${agentPortalUrl()}/properties`, label: 'See your homes' });
  }

  async notifyRequestDeclined(request: AgentRequest) {
    try {
      const landlord = await this.landlordRepo.findOne({
        where: { id: request.landlordId },
        relations: ['user'],
      });
      this.notify(
        landlord?.user?.email,
        'About your caretaker request',
        [
          "We can't assign a TuCasa caretaker to you right now.",
          ...(request.declineReason ? [request.declineReason] : []),
          'You can ask again later, or add an agent you know from your Agents page.',
        ],
        this.landlordAgentsLink(),
      );
    } catch (err) {
      this.logger.warn(`notifyRequestDeclined failed: ${(err as Error).message}`);
    }
  }

  async notifyInviteAnswered(assignmentId: string, invitee: Users, accepted: boolean) {
    try {
      const a = await this.loadAssignment(assignmentId);
      const name = accepted ? nameOf(invitee) : (a?.inviteEmail ?? 'The agent you invited');
      this.notify(
        a?.landlord?.user?.email,
        accepted ? `${name} is now your agent` : `${name} declined to be your agent`,
        [
          accepted
            ? `${name} accepted your invitation. They earn ${a?.commissionPct}% of the rent on bookings they accept.`
            : `${name} declined your invitation to be your agent.`,
        ],
        this.landlordAgentsLink(),
      );
    } catch (err) {
      this.logger.warn(`notifyInviteAnswered failed: ${(err as Error).message}`);
    }
  }

  /** Live assignments that let agents handle bookings for this property. */
  async bookingAgentsFor(propertyId: string) {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
      select: { id: true, landlordId: true },
    });
    if (!property) return [];
    const assignments = await this.assignmentRepo.find({
      where: {
        landlordId: property.landlordId,
        status: AssignmentStatus.ACTIVE,
        agent: { status: AgentStatus.ACTIVE },
      },
      relations: ['agent', 'agent.user'],
      order: { createdAt: 'ASC' },
    });
    return assignments.filter(
      (a) =>
        a.permissions?.bookings &&
        (!a.propertyIds?.length || a.propertyIds.includes(propertyId)),
    );
  }

  /** A tenant asked to book: tell the agents who can answer it, or the landlord when nobody looks after the home. */
  async notifyNewBooking(bookingId: string) {
    try {
      const booking = await this.bookingRepo.findOne({
        where: { id: bookingId },
        relations: ['user', 'property', 'property.landlord', 'property.landlord.user'],
      });
      if (!booking) return;
      const tenant = nameOf(booking.user);
      const home = theHome(booking.property);
      const landlord = booking.property.landlord?.user;
      const subject = `${tenant} asked to rent ${home}`;
      const moving = `They want to move in on ${longDay(String(booking.moveInDate))}.`;
      const agents = await this.bookingAgentsFor(booking.propertyId);
      for (const a of agents) {
        this.notify(
          a.agent?.user?.email,
          subject,
          [`Answer for ${nameOf(landlord)} within a day. ${moving}`, `If you say yes, you earn ${a.commissionPct}% of the rent once they pay.`],
          { url: `${agentPortalUrl()}/bookings/${booking.id}`, label: 'Answer the request' },
          'request',
        );
      }
      if (!agents.length)
        this.notify(landlord?.email, subject, [`Say yes or no within a day. ${moving}`], {
          url: `${siteUrl()}/landlord/bookings/${booking.id}/manage`,
          label: 'Answer the request',
        }, 'request');
    } catch (err) {
      this.logger.warn(`notifyNewBooking failed: ${(err as Error).message}`);
    }
  }

  /** A tenant sent a document again: tell whoever answers the request. */
  async notifyDocumentSent(bookingId: string, document: string, again = true) {
    try {
      const booking = await this.bookingRepo.findOneOrFail({ where: { id: bookingId }, relations: ['user', 'property', 'property.landlord', 'property.landlord.user'] });
      const tenant = nameOf(booking.user);
      const agents = await this.bookingAgentsFor(booking.propertyId);
      const to = agents.length
        ? agents.map((a) => ({ email: a.agent?.user?.email, url: `${agentPortalUrl()}/bookings/${booking.id}` }))
        : [{ email: booking.property.landlord?.user?.email, url: `${siteUrl()}/landlord/bookings/${booking.id}/manage` }];
      for (const t of to) this.notify(t.email, `${tenant} sent ${again ? `their ${lower(document)} again` : `the ${lower(document)} you asked for`}`, [`It's with ${tenant}'s request for ${theHome(booking.property)}.`], { url: t.url, label: 'See the request' });
    } catch (err) {
      this.logger.warn(`notifyDocumentSent failed: ${(err as Error).message}`);
    }
  }

  /** An agent accepted or declined a booking: tell the landlord. */
  async notifyAgentAnswered(bookingId: string, agentUser: Users, status: BookingStatus) {
    if (status !== BookingStatus.CONFIRMED && status !== BookingStatus.REJECTED) return;
    try {
      const booking = await this.bookingRepo.findOne({
        where: { id: bookingId },
        relations: ['user', 'property', 'property.landlord', 'property.landlord.user'],
      });
      if (!booking) return;
      const agent = nameOf(agentUser);
      const tenant = nameOf(booking.user);
      const accepted = status === BookingStatus.CONFIRMED;
      this.notify(
        booking.property?.landlord?.user?.email,
        `${agent} ${accepted ? 'accepted' : 'declined'} ${tenant}'s booking`,
        [
          accepted
            ? `${agent} accepted ${tenant}'s booking (${booking.bookingReference}). ${tenant} has 7 days to view and pay, and the landlord can undo this yes until they pay. ${agent}'s share comes out of the rent once they do.`
            : `${agent} declined ${tenant}'s booking (${booking.bookingReference}).`,
        ],
        { url: `${siteUrl()}/landlord/bookings`, label: 'See your bookings' },
      );
    } catch (err) {
      this.logger.warn(`notifyAgentAnswered failed: ${(err as Error).message}`);
    }
  }

  /**
   * The landlord undid the agent's yes. The agent sees the reason and note;
   * the tenant gets a gentle message and any viewing fee back.
   */
  async notifyApprovalUndone(bookingId: string, reason: string, note?: string) {
    try {
      const booking = await this.bookingRepo.findOne({ where: { id: bookingId }, relations: ['user'] });
      if (!booking) return;
      const agentUser = booking.confirmedBy
        ? (await this.agentRepo.findOne({ where: { userId: booking.confirmedBy }, relations: ['user'] }))?.user
        : null;
      const tenant = nameOf(booking.user);
      this.notify(agentUser?.email, `The landlord undid your yes for ${tenant}`, [
        `Reason: ${reason}.`,
        ...(note?.trim() ? [`Their note: ${note.trim()}`] : []),
        `${tenant} has been told the landlord decided not to go ahead.`,
      ]);
      this.notify(booking.user?.email, 'Update on your request', [
        'The landlord has decided not to go ahead with this home. Any inspection fee you paid is on its way back to you.',
        'Other homes near you are still open to request.',
      ], { url: `${siteUrl()}/tenant/booking`, label: 'See your requests' });
    } catch (err) {
      this.logger.warn(`notifyApprovalUndone failed: ${(err as Error).message}`);
    }
  }

  async notifyCommissionReversed(allocationId: string, paidOut: boolean) {
    try {
      const a = await this.allocationRepo.findOne({
        where: { id: allocationId },
        relations: ['booking', 'payment'],
      });
      if (!a?.agentId) return;
      const agent = await this.agentRepo.findOne({ where: { id: a.agentId }, relations: ['user'] });
      const amount = new Intl.NumberFormat('en-NG', {
        style: 'currency',
        currency: a.payment?.currency ?? 'NGN',
        maximumFractionDigits: 0,
      }).format(Number(a.amountKobo) / 100);
      this.notify(
        agent?.user?.email,
        `Booking ${a.booking?.bookingReference ?? ''} was refunded`,
        [
          `The tenant's payment for booking ${a.booking?.bookingReference ?? ''} was refunded, so your ${amount} share no longer applies.`,
          paidOut
            ? 'TuCasa had already sent you this amount. Our team will contact you about it.'
            : "It won't be paid to you.",
        ],
        { url: `${agentPortalUrl()}/earnings`, label: 'See your earnings' },
      );
    } catch (err) {
      this.logger.warn(`notifyCommissionReversed failed: ${(err as Error).message}`);
    }
  }
}
