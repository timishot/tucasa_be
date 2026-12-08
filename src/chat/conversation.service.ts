// chat/conversation.service.ts
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Conversation } from '@database/entities/message/conversation.entity';
import { CreateConversationDto } from '@/common/dto/message.dto';

@Injectable()
export class ConversationService {
  constructor(
    @InjectRepository(Conversation)
    private conversationRepository: Repository<Conversation>,
  ) {}

  async createOrGet(
    data: CreateConversationDto & { participantOneId: string },
  ): Promise<Conversation> {
    let conversation = await this.conversationRepository.findOne({
      where: [
        {
          participantOneId: data.participantOneId,
          participantTwoId: data.participantTwoId,
          propertyId: data.propertyId,
        },
        {
          participantOneId: data.participantTwoId,
          participantTwoId: data.participantOneId,
          propertyId: data.propertyId,
        },
      ],
    });

    if (!conversation) {
      conversation = this.conversationRepository.create({
        participantOneId: data.participantOneId,
        participantTwoId: data.participantTwoId,
        propertyId: data.propertyId,
        isActive: true,
      });
      conversation = await this.conversationRepository.save(conversation);
    }

    return conversation;
  }

  async getUserConversations(userId: string): Promise<Conversation[]> {
    return await this.conversationRepository.find({
      where: [
        { participantOneId: userId, isActive: true },
        { participantTwoId: userId, isActive: true },
      ],
      relations: ['property', 'participantOne', 'participantTwo'],
      order: { lastMessageAt: 'DESC', updatedAt: 'DESC' },
    });
  }

  async findById(id: string): Promise<Conversation> {
    const conversation = await this.conversationRepository.findOne({
      where: { id },
      relations: ['property', 'participantOne', 'participantTwo'],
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
