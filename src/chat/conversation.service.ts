// chat/conversation.service.ts
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Conversation } from '@database/entities/message/conversation.entity';
import { CreateConversationDto } from '@/common/dto/message.dto';
import { Property } from '@database/entities/property/property.entity';
import { Booking, BookingStatus } from '@database/entities/booking/booking.entity';
import { AgentsService } from '@/modules/agents/agents.service';

@Injectable()
export class ConversationService {
  constructor(
    @InjectRepository(Conversation)
    private conversationRepository: Repository<Conversation>,
    @InjectRepository(Property)
    private propertyRepository: Repository<Property>,
    @InjectRepository(Booking)
    private bookingRepository: Repository<Booking>,
    private agents: AgentsService,
  ) {}

  /**
   * On a home an agent looks after, the tenant talks to the agent, not the
   * landlord, until they've paid. Returns the agent when a chat between
   * these two people about this home isn't allowed yet; otherwise null.
   */
  async agentAnswersInstead(
    propertyId: string | null | undefined,
    a: string,
    b: string,
  ): Promise<{ userId: string; name: string | null } | null> {
    if (!propertyId) return null;
    const property = await this.propertyRepository.findOne({
      where: { id: propertyId },
      relations: ['landlord'],
      select: { id: true, landlordId: true, landlord: { id: true, userId: true } },
    });
    const landlordUserId = property?.landlord?.userId;
    if (!landlordUserId || (a !== landlordUserId && b !== landlordUserId)) return null;
    const tenantId = a === landlordUserId ? b : a;
    const agent = await this.agents.agentLookingAfter(propertyId);
    if (!agent || agent.userId === tenantId) return null;
    const paid = await this.bookingRepository.exists({
      where: { userId: tenantId, propertyId, status: BookingStatus.COMPLETED },
    });
    return paid ? null : { userId: agent.userId, name: agent.name };
  }

  /**
   * Start a chat, applying the agent rule: a tenant who messages the
   * landlord of an agent-run home before paying is put through to the
   * agent; a landlord can't start that chat.
   */
  async open(
    userId: string,
    data: CreateConversationDto,
  ): Promise<Conversation & { answeredBy: { id: string; name: string | null } | null }> {
    const agent = await this.agentAnswersInstead(data.propertyId, userId, data.participantTwoId);
    if (agent) {
      const tenantIsAsking = data.participantTwoId !== agent.userId && (await this.isLandlordOf(data.propertyId, data.participantTwoId));
      if (!tenantIsAsking) {
        throw new ForbiddenException(
          `${agent.name ?? 'Your agent'} answers tenants about this home until they pay.`,
        );
      }
      const withAgent = await this.createOrGet({ participantOneId: userId, participantTwoId: agent.userId, propertyId: data.propertyId });
      return Object.assign(withAgent, { answeredBy: { id: agent.userId, name: agent.name } });
    }
    return Object.assign(await this.createOrGet({ participantOneId: userId, ...data }), { answeredBy: null });
  }

  private async isLandlordOf(propertyId: string | undefined, userId: string): Promise<boolean> {
    if (!propertyId) return false;
    return this.propertyRepository.exists({ where: { id: propertyId, landlord: { userId } } });
  }

  /** The chat between two people about a home or an item, started if they don't have one. */
  async createOrGet(data: {
    participantOneId: string;
    participantTwoId: string;
    propertyId?: string | null;
    itemId?: string | null;
  }): Promise<Conversation> {
    const { participantOneId, participantTwoId } = data;
    const propertyId = data.propertyId ?? null;
    const itemId = data.itemId ?? null;
    // An undefined value would drop the condition and match any chat they have.
    const about = { propertyId: propertyId ?? IsNull(), itemId: itemId ?? IsNull() };
    const find = () =>
      this.conversationRepository.findOne({
        where: [
          { participantOneId, participantTwoId, ...about },
          { participantOneId: participantTwoId, participantTwoId: participantOneId, ...about },
        ],
      });

    const existing = await find();
    if (existing) return existing;
    try {
      return await this.conversationRepository.save(
        this.conversationRepository.create({ participantOneId, participantTwoId, propertyId, itemId, isActive: true }),
      );
    } catch (err) {
      // Started at the same moment from another tab: use that one.
      const theirs = await find();
      if (theirs) return theirs;
      throw err;
    }
  }

  async getUserConversations(userId: string): Promise<Conversation[]> {
    return await this.conversationRepository.find({
      where: [
        { participantOneId: userId, isActive: true },
        { participantTwoId: userId, isActive: true },
      ],
      relations: ['property', 'item', 'participantOne', 'participantTwo'],
      order: { lastMessageAt: 'DESC', updatedAt: 'DESC' },
    });
  }

  async findById(id: string): Promise<Conversation> {
    const conversation = await this.conversationRepository.findOne({
      where: { id },
      relations: ['property', 'item', 'participantOne', 'participantTwo'],
    });
    if (!conversation) {
      throw new NotFoundException('Conversation not found');
    }
    return conversation;
  }

  isParticipant(conversation: Conversation, userId: string): boolean {
    return (
      conversation.participantOneId === userId ||
      conversation.participantTwoId === userId
    );
  }

  /**
   * Load a conversation only if `userId` is one of its two participants.
   */
  async findForParticipant(id: string, userId: string): Promise<Conversation> {
    const conversation = await this.findById(id);
    if (!this.isParticipant(conversation, userId)) {
      throw new ForbiddenException('You are not part of this conversation');
    }
    return conversation;
  }

  async updateLastMessage(
    conversationId: string,
    message: string,
    timestamp: Date,
  ): Promise<void> {
    await this.conversationRepository.update(conversationId, {
      lastMessage: message,
      lastMessageAt: timestamp,
    });
  }
}
