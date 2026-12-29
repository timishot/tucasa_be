// chat/conversation.service.ts
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, MoreThan, Repository } from 'typeorm';
import { Conversation } from '@database/entities/message/conversation.entity';
import { CreateConversationDto } from '@/common/dto/message.dto';
import { Property, PropertyStatus } from '@database/entities/property/property.entity';
import { Viewing } from '@database/entities/viewing/viewing.entity';
import { Booking, BookingStatus } from '@database/entities/booking/booking.entity';
import { IdentityCheckService } from '@/modules/identity-check/identity-check.service';
import { personName } from '@/common/utils/format';
import { OwnTenantsService } from '@/modules/tenants/own-tenants.service';
import { ChatReader } from './chat-reader.entity';
import { AgentsService } from '@/modules/agents/agents.service';

/** New chats one person can start in 24 hours. */
const NEW_CHATS_A_DAY = 50;

type Side = 'landlord' | 'agent' | 'lister' | null;

@Injectable()
export class ConversationService {
  constructor(
    @InjectRepository(Conversation)
    private conversationRepository: Repository<Conversation>,
    @InjectRepository(Property)
    private propertyRepository: Repository<Property>,
    @InjectRepository(Booking)
    private bookingRepository: Repository<Booking>,
    @InjectRepository(ChatReader)
    private readers: Repository<ChatReader>,
    private agents: AgentsService,
    private identity: IdentityCheckService,
    private ownTenants: OwnTenantsService,
  ) {}

  /**
   * Tenants finish their checks before they write to landlords and agents.
   * Someone who has paid for the home can always reach whoever looks after it.
   * Landlords and agents asking about a home that isn't theirs do the same checks.
   */
  async assertMayWrite(userId: string, propertyId?: string | null): Promise<void> {
    const { missing } = await this.identity.missingToAsk(userId);
    if (!missing.length) return;
    if (propertyId && (await this.sideOf(propertyId, userId))) return;
    if (
      propertyId &&
      ((await this.bookingRepository.exists({ where: { userId, propertyId, status: BookingStatus.COMPLETED } })) ||
        (await this.ownTenants.livesIn(userId, propertyId)))
    )
      return;
    await this.identity.assertReadyToAsk(userId, 'message landlords and agents');
  }

  /** What this person is to a home: its landlord, the agent who works on it, the agent who listed it, or nobody. */
  private async sideOf(propertyId: string, userId: string): Promise<Side> {
    const home = await this.propertyRepository.findOne({ where: { id: propertyId }, relations: ['landlord'], select: { id: true, listedById: true, landlord: { id: true, userId: true } } });
    if (home?.landlord?.userId === userId) return 'landlord';
    if ((await this.agents.homesOf(userId)).includes(propertyId)) return 'agent';
    return home?.listedById === userId ? 'lister' : null;
  }

  /** They asked to rent it, booked an inspection there, or live there. */
  private async knowsHome(userId: string, propertyId: string): Promise<boolean> {
    return (
      (await this.bookingRepository.exists({ where: { userId, propertyId } })) ||
      (await this.bookingRepository.manager.exists(Viewing, { where: { tenantId: userId, propertyId } })) ||
      (await this.ownTenants.livesIn(userId, propertyId))
    );
  }

  /**
   * A chat about a home is between someone who runs it and someone who can see it. Whoever runs
   * it can only start one with people who already have something to do with the home.
   */
  private async assertConnected(me: string, other: string, propertyId: string): Promise<void> {
    if (me === other) throw new BadRequestException("You can't message yourself");
    const [mine, theirs] = [await this.sideOf(propertyId, me), await this.sideOf(propertyId, other)];
    // The agent who listed it may have stopped since, so that only lets them reach its landlord.
    const runs = (s: Side) => s === 'landlord' || s === 'agent';
    if (mine && theirs) return;
    if (runs(mine) && (await this.knowsHome(other, propertyId))) return;
    if (runs(theirs)) {
      const home = await this.propertyRepository.findOne({ where: { id: propertyId }, relations: ['landlord', 'landlord.user'] });
      if (home?.status === PropertyStatus.PUBLISHED && !home.removedAt && !home.landlord?.user?.banned) return;
      if (await this.knowsHome(me, propertyId)) return;
    }
    throw new ForbiddenException("You can't start a chat with this person about this home");
  }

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
    if (paid || (await this.ownTenants.livesIn(tenantId, propertyId))) return null;
    return { userId: agent.userId, name: agent.name };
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
    if (!(await this.between(userId, data.participantTwoId, { propertyId: data.propertyId, itemId: null }))) await this.assertConnected(userId, data.participantTwoId, data.propertyId);
    await this.assertMayWrite(userId, data.propertyId);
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

  /** The chat these two already have about a home or an item. */
  private between(a: string, b: string, { propertyId, itemId }: { propertyId: string | null; itemId: string | null }) {
    // An undefined value would drop the condition and match any chat they have.
    const about = { propertyId: propertyId ?? IsNull(), itemId: itemId ?? IsNull() };
    return this.conversationRepository.findOne({
      where: [
        { participantOneId: a, participantTwoId: b, ...about },
        { participantOneId: b, participantTwoId: a, ...about },
      ],
    });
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
    const find = () => this.between(participantOneId, participantTwoId, { propertyId, itemId });

    const existing = await find();
    if (existing) return existing;
    const today = await this.conversationRepository.count({ where: { participantOneId, createdAt: MoreThan(new Date(Date.now() - 86_400_000)) } });
    if (today >= NEW_CHATS_A_DAY) throw new HttpException("You've started a lot of chats today. Try again tomorrow.", 429);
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

  // ─── A landlord reading their agent's chats ──────────────

  /**
   * On a home an agent looks after, its landlord can read what the agent and a
   * tenant write, but not write there. Null when nobody reads this chat along.
   */
  async readerOf(c: Conversation): Promise<{ id: string; name: string | null; agentId: string; agentName: string | null } | null> {
    if (!c.propertyId || c.itemId) return null;
    const home = await this.propertyRepository.findOne({ where: { id: c.propertyId }, relations: ['landlord', 'landlord.user'] });
    const landlord = home?.landlord?.user;
    if (!landlord || this.isParticipant(c, landlord.id)) return null;
    const agent = await this.agents.agentLookingAfter(c.propertyId);
    if (!agent || !this.isParticipant(c, agent.userId)) return null;
    return { id: landlord.id, name: personName(landlord), agentId: agent.userId, agentName: agent.name };
  }

  /** Whether the tenant in an agent's chat has paid, so the landlord can write to them too. */
  tenantPaid(c: Conversation, agentId: string): Promise<boolean> {
    const userId = c.participantOneId === agentId ? c.participantTwoId : c.participantOneId;
    return this.bookingRepository.exists({ where: { userId, propertyId: c.propertyId!, status: BookingStatus.COMPLETED } });
  }

  async readUpTo(conversationId: string, userId: string): Promise<Date | null> {
    return (await this.readers.findOneBy({ conversationId, userId }))?.seenAt ?? null;
  }

  async landlordRead(conversationId: string, userId: string): Promise<Date> {
    const seenAt = new Date();
    await this.readers.upsert({ conversationId, userId, seenAt }, ['conversationId', 'userId']);
    return seenAt;
  }

  /** The chats a landlord can read along: their agents' with tenants, about homes those agents look after. */
  async readAlong(landlordUserId: string): Promise<{ conversation: Conversation; agentId: string; agentName: string | null }[]> {
    const theirs = await this.conversationRepository
      .createQueryBuilder('c')
      .innerJoinAndSelect('c.property', 'p')
      .innerJoin('p.landlord', 'l')
      .leftJoinAndSelect('c.participantOne', 'one')
      .leftJoinAndSelect('c.participantTwo', 'two')
      .where('l."userId" = :id AND c."itemId" IS NULL AND c."isActive" AND c."lastMessageAt" IS NOT NULL', { id: landlordUserId })
      .andWhere('c."participantOneId" <> :id AND c."participantTwoId" <> :id')
      .getMany();
    const agents = new Map(await Promise.all([...new Set(theirs.map((c) => c.propertyId!))].map(async (id) => [id, await this.agents.agentLookingAfter(id)] as const)));
    return theirs.flatMap((conversation) => {
      const agent = agents.get(conversation.propertyId!);
      return agent && this.isParticipant(conversation, agent.userId) ? [{ conversation, agentId: agent.userId, agentName: agent.name }] : [];
    });
  }

  /** For someone in the chat, or the landlord reading it along. */
  async findForReader(id: string, userId: string): Promise<{ conversation: Conversation; readOnly: boolean }> {
    const conversation = await this.findById(id);
    if (this.isParticipant(conversation, userId)) return { conversation, readOnly: false };
    if ((await this.readerOf(conversation))?.id === userId) return { conversation, readOnly: true };
    throw new ForbiddenException('You are not part of this conversation');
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
