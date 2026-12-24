import { ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThan, Repository } from 'typeorm';
import { AgentsService } from '@/modules/agents/agents.service';
import { Booking, BookingStatus } from '@database/entities/booking/booking.entity';
import { Conversation } from '@database/entities/message/conversation.entity';
import { Message } from '@database/entities/message/message.entity';
import { Property } from '@database/entities/property/property.entity';

const MINUTE = 60_000;
/** Calls nobody picked up before someone has to wait, and for how long. */
const UNANSWERED_LIMIT = 3;
const UNANSWERED_WAIT = 10 * MINUTE;

/** Who may call whom. */
@Injectable()
export class CallsService {
  constructor(
    @InjectRepository(Property) private readonly homes: Repository<Property>,
    @InjectRepository(Booking) private readonly bookings: Repository<Booking>,
    @InjectRepository(Message) private readonly messages: Repository<Message>,
    private readonly agents: AgentsService,
  ) {}

  /**
   * Calling opens once the landlord says yes, and stays open while the tenant lives there. On a
   * home an agent looks after, calls are between the tenant and the agent.
   */
  async allowed(c: Pick<Conversation, 'propertyId' | 'itemId' | 'participantOneId' | 'participantTwoId'>): Promise<boolean> {
    if (!c.propertyId || c.itemId) return false;
    const home = await this.homes.findOne({ where: { id: c.propertyId }, relations: ['landlord'], select: { id: true, landlord: { id: true, userId: true } } });
    const host = (await this.agents.agentLookingAfter(c.propertyId))?.userId ?? home?.landlord?.userId;
    const pair = [c.participantOneId, c.participantTwoId];
    if (!host || !pair.includes(host)) return false;
    const tenantId = pair.find((id) => id !== host);
    if (!tenantId) return false;
    return this.bookings.exists({ where: { userId: tenantId, propertyId: c.propertyId, status: In([BookingStatus.CONFIRMED, BookingStatus.COMPLETED]) } });
  }

  async assertMayCall(c: Conversation, callerId: string): Promise<void> {
    if (!(await this.allowed(c))) throw new ForbiddenException('You can call once the request for this home is accepted.');
    const ignored = await this.messages.count({
      where: { conversationId: c.id, senderId: callerId, callSeconds: 0, createdAt: MoreThan(new Date(Date.now() - UNANSWERED_WAIT)) },
    });
    if (ignored >= UNANSWERED_LIMIT) throw new ConflictException("They haven't picked up. Send a message, or try again in 10 minutes.");
  }
}
