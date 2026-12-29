// // //
// // //
// // // // chat/message.service.ts
// // // import { Injectable, NotFoundException } from '@nestjs/common';
// // // import { InjectRepository } from '@nestjs/typeorm';
// // // import { Repository } from 'typeorm';
// // // import {
// // //   Message,
// // //   MessageStatus,
// // //   MessageType,
// // // } from '@database/entities/message/message.entity';
// // // import { ConversationService } from './conversation.service';
// // //
// // // @Injectable()
// // // export class MessageService {
// // //   constructor(
// // //     @InjectRepository(Message)
// // //     private messageRepository: Repository<Message>,
// // //     private conversationService: ConversationService,
// // //   ) {}
// // //
// // //   async createMessage(data: {
// // //     conversationId: string;
// // //     senderId: string;
// // //     content: string;
// // //     attachments?: any[];
// // //     type?: MessageType;
// // //   }): Promise<Message> {
// // //     // Get conversation to find receiver
// // //     const conversation = await this.conversationService.findById(data.conversationId);
// // //     const receiverId = conversation.participantOneId === data.senderId
// // //       ? conversation.participantTwoId
// // //       : conversation.participantOneId;
// // //
// // //     const message = this.messageRepository.create({
// // //       conversationId: data.conversationId,
// // //       senderId: data.senderId,
// // //       receiverId: receiverId,
// // //       content: data.content,
// // //       type: data.type || MessageType.TEXT,
// // //       attachments: data.attachments || [],
// // //       status: MessageStatus.SENT,
// // //     });
// // //
// // //     return await this.messageRepository.save(message);
// // //   }
// // //
// // //   async findMessagesByConversation(
// // //     conversationId: string,
// // //     userId: string,
// // //     page: number = 1,
// // //     limit: number = 50,
// // //   ): Promise<{ messages: Message[]; total: number }> {
// // //     const [messages, total] = await this.messageRepository.findAndCount({
// // //       where: { conversationId },
// // //       relations: ['sender'],
// // //       order: { createdAt: 'DESC' },
// // //       skip: (page - 1) * limit,
// // //       take: limit,
// // //     });
// // //
// // //     // Mark messages as delivered
// // //     await this.messageRepository.update(
// // //       {
// // //         conversationId,
// // //         receiverId: userId,
// // //         status: MessageStatus.SENT,
// // //       },
// // //       { status: MessageStatus.DELIVERED },
// // //     );
// // //
// // //     return { messages: messages.reverse(), total };
// // //   }
// // //
// // //   async markAsRead(messageId: string, userId: string): Promise<void> {
// // //     await this.messageRepository.update(
// // //       {
// // //         id: messageId,
// // //         receiverId: userId,
// // //       },
// // //       { status: MessageStatus.READ },
// // //     );
// // //   }
// // //
// // //   async getUnreadCount(userId: string): Promise<number> {
// // //     return await this.messageRepository.count({
// // //       where: {
// // //         receiverId: userId,
// // //         status: MessageStatus.SENT,
// // //       },
// // //     });
// // //   }
// // //
// // //   async getUnreadCountByConversation(userId: string, conversationId: string): Promise<number> {
// // //     return await this.messageRepository.count({
// // //       where: {
// // //         receiverId: userId,
// // //         conversationId,
// // //         status: MessageStatus.SENT,
// // //       },
// // //     });
// // //   }
// // //
// // //   async findById(id: string): Promise<Message> {
// // //     const message = await this.messageRepository.findOne({
// // //       where: { id },
// // //       relations: ['sender', 'receiver'],
// // //     });
// // //     if (!message) {
// // //       throw new NotFoundException('Message not found');
// // //     }
// // //     return message;
// // //   }
// // // }
// //
// // // chat/message.service.ts
// // import { Injectable, NotFoundException } from '@nestjs/common';
// // import { InjectRepository } from '@nestjs/typeorm';
// // import { Repository } from 'typeorm';
// // import {
// //   Message,
// //   MessageStatus,
// //   MessageType,
// // } from '@database/entities/message/message.entity';
// // import { ConversationService } from './conversation.service';
// //
// // @Injectable()
// // export class MessageService {
// //   constructor(
// //     @InjectRepository(Message)
// //     private messageRepository: Repository<Message>,
// //     private conversationService: ConversationService,
// //   ) {}
// //
// //   async createMessage(data: {
// //     conversationId: string;
// //     senderId: string;
// //     content: string;
// //     attachments?: any[];
// //     type?: MessageType;
// //   }): Promise<Message> {
// //     const conversation = await this.conversationService.findById(data.conversationId);
// //     const receiverId = conversation.participantOneId === data.senderId
// //       ? conversation.participantTwoId
// //       : conversation.participantOneId;
// //
// //     const message = this.messageRepository.create({
// //       conversationId: data.conversationId,
// //       senderId: data.senderId,
// //       receiverId: receiverId,
// //       content: data.content,
// //       type: data.type || MessageType.TEXT,
// //       attachments: data.attachments || [],
// //       status: MessageStatus.SENT,
// //     });
// //
// //     return await this.messageRepository.save(message);
// //   }
// //
// //   async findMessagesByConversation(
// //     conversationId: string,
// //     userId: string,
// //     page: number = 1,
// //     limit: number = 50,
// //   ): Promise<{ messages: Message[]; total: number }> {
// //     const [messages, total] = await this.messageRepository.findAndCount({
// //       where: { conversationId },
// //       relations: ['sender'],
// //       order: { createdAt: 'DESC' },
// //       skip: (page - 1) * limit,
// //       take: limit,
// //     });
// //
// //     // Mark messages as delivered first
// //     await this.messageRepository.update(
// //       {
// //         conversationId,
// //         receiverId: userId,
// //         status: MessageStatus.SENT,
// //       },
// //       { status: MessageStatus.DELIVERED },
// //     );
// //
// //     return { messages: messages.reverse(), total };
// //   }
// //
// //   async markAsRead(messageId: string, userId: string): Promise<void> {
// //     await this.messageRepository.update(
// //       {
// //         id: messageId,
// //         receiverId: userId,
// //       },
// //       { status: MessageStatus.READ },
// //     );
// //   }
// //
// //   // NEW: Mark all messages in a conversation as read
// //   async markConversationAsRead(conversationId: string, userId: string): Promise<number> {
// //     const result = await this.messageRepository.update(
// //       {
// //         conversationId,
// //         receiverId: userId,
// //         status: MessageStatus.SENT,
// //       },
// //       { status: MessageStatus.READ },
// //     );
// //     return result.affected || 0;
// //   }
// //
// //   async getUnreadCount(userId: string): Promise<number> {
// //     return await this.messageRepository.count({
// //       where: {
// //         receiverId: userId,
// //         status: MessageStatus.SENT,
// //       },
// //     });
// //   }
// //
// //   async getUnreadCountByConversation(userId: string, conversationId: string): Promise<number> {
// //     return await this.messageRepository.count({
// //       where: {
// //         receiverId: userId,
// //         conversationId,
// //         status: MessageStatus.SENT,
// //       },
// //     });
// //   }
// //
// //   async findById(id: string): Promise<Message> {
// //     const message = await this.messageRepository.findOne({
// //       where: { id },
// //       relations: ['sender', 'receiver'],
// //     });
// //     if (!message) {
// //       throw new NotFoundException('Message not found');
// //     }
// //     return message;
// //   }
// // }
//
// // chat/message.service.ts
// import { Injectable, NotFoundException } from '@nestjs/common';
// import { InjectRepository } from '@nestjs/typeorm';
// import { Repository, In } from 'typeorm';
// import {
//   Message,
//   MessageStatus,
//   MessageType,
// } from '@database/entities/message/message.entity';
// import { ConversationService } from './conversation.service';
//
// @Injectable()
// export class MessageService {
//   constructor(
//     @InjectRepository(Message)
//     private messageRepository: Repository<Message>,
//     private conversationService: ConversationService,
//   ) {}
//
//   async createMessage(data: {
//     conversationId: string;
//     senderId: string;
//     content: string;
//     attachments?: any[];
//     type?: MessageType;
//   }): Promise<Message> {
//     const conversation = await this.conversationService.findById(data.conversationId);
//     const receiverId = conversation.participantOneId === data.senderId
//       ? conversation.participantTwoId
//       : conversation.participantOneId;
//
//     const message = this.messageRepository.create({
//       conversationId: data.conversationId,
//       senderId: data.senderId,
//       receiverId: receiverId,
//       content: data.content,
//       type: data.type || MessageType.TEXT,
//       attachments: data.attachments || [],
//       status: MessageStatus.SENT,
//     });
//
//     return await this.messageRepository.save(message);
//   }
//
//   async findMessagesByConversation(
//     conversationId: string,
//     userId: string,
//     page: number = 1,
//     limit: number = 50,
//   ): Promise<{ messages: Message[]; total: number }> {
//     const [messages, total] = await this.messageRepository.findAndCount({
//       where: { conversationId },
//       relations: ['sender'],
//       order: { createdAt: 'DESC' },
//       skip: (page - 1) * limit,
//       take: limit,
//     });
//
//     // Mark messages as delivered
//     await this.messageRepository.update(
//       {
//         conversationId,
//         receiverId: userId,
//         status: In([MessageStatus.SENT]), // Only mark SENT as DELIVERED
//       },
//       { status: MessageStatus.DELIVERED },
//     );
//
//     return { messages: messages.reverse(), total };
//   }
//
//   async markAsRead(messageId: string, userId: string): Promise<void> {
//     await this.messageRepository.update(
//       {
//         id: messageId,
//         receiverId: userId,
//         status: In([MessageStatus.SENT, MessageStatus.DELIVERED]),
//       },
//       { status: MessageStatus.READ },
//     );
//   }
//
//   // FIX: Mark all messages in a conversation as read - include both SENT and DELIVERED
//   async markConversationAsRead(conversationId: string, userId: string): Promise<number> {
//     const result = await this.messageRepository.update(
//       {
//         conversationId,
//         receiverId: userId,
//         status: In([MessageStatus.SENT, MessageStatus.DELIVERED]), // FIX: Include both statuses
//       },
//       { status: MessageStatus.READ },
//     );
//     return result.affected || 0;
//   }
//
//   // FIX: Count unread messages - include both SENT and DELIVERED
//   async getUnreadCount(userId: string): Promise<number> {
//     return await this.messageRepository.count({
//       where: {
//         receiverId: userId,
//         status: In([MessageStatus.SENT, MessageStatus.DELIVERED]), // FIX: Include both statuses
//       },
//     });
//   }
//
//   // FIX: Count unread messages by conversation - include both SENT and DELIVERED
//   async getUnreadCountByConversation(userId: string, conversationId: string): Promise<number> {
//     return await this.messageRepository.count({
//       where: {
//         receiverId: userId,
//         conversationId,
//         status: In([MessageStatus.SENT, MessageStatus.DELIVERED]), // FIX: Include both statuses
//       },
//     });
//   }
//
//   async findById(id: string): Promise<Message> {
//     const message = await this.messageRepository.findOne({
//       where: { id },
//       relations: ['sender', 'receiver'],
//     });
//     if (!message) {
//       throw new NotFoundException('Message not found');
//     }
//     return message;
//   }
// }

// chat/message.service.ts (Update getUnreadCount to use In operator)
import { MessageReport } from '@database/entities/message/message-report.entity';
import { toPublicUser } from '@/common/utils/public-views';
import { Users } from '@database/entities';
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import {
  Message,
  MessageStatus,
  MessageType,
} from '@database/entities/message/message.entity';
import { TenantNewsService } from '@/modules/notifications/tenant-news.service';
import { ConversationService } from './conversation.service';

/** Messages in one page of a chat. */
const MOST_AT_ONCE = 100;

@Injectable()
export class MessageService {
  constructor(
    @InjectRepository(Message)
    private messageRepository: Repository<Message>,
    private conversationService: ConversationService,
    private news: TenantNewsService,
  ) {}

  async createMessage(data: {
    conversationId: string;
    senderId: string;
    content: string;
    attachments?: any[];
    type?: MessageType;
  }): Promise<Message> {
    const conversation = await this.conversationService.findById(data.conversationId);
    const receiverId = conversation.participantOneId === data.senderId
      ? conversation.participantTwoId
      : conversation.participantOneId;

    const message = this.messageRepository.create({
      conversationId: data.conversationId,
      senderId: data.senderId,
      receiverId: receiverId,
      content: data.content,
      type: data.type || MessageType.TEXT,
      attachments: data.attachments || [],
      status: MessageStatus.SENT,
    });

    const saved = await this.messageRepository.save(message);
    // Before anyone hears of the message, so reading it straight away clears this too.
    await this.news.newMessage(conversation, data.senderId, receiverId);
    return saved;
  }

  /** The line a call leaves in the chat. Only a missed one counts as unread. */
  async recordCall(conversationId: string, callerId: string, seconds: number): Promise<Message> {
    const conversation = await this.conversationService.findById(conversationId);
    const receiverId = conversation.participantOneId === callerId ? conversation.participantTwoId : conversation.participantOneId;
    const content = seconds ? 'Call' : 'Missed call';
    const saved = await this.messageRepository.save(
      this.messageRepository.create({ conversationId, senderId: callerId, receiverId, content, type: MessageType.TEXT, attachments: [], callSeconds: seconds, status: seconds ? MessageStatus.READ : MessageStatus.SENT }),
    );
    await this.conversationService.updateLastMessage(conversationId, content, saved.createdAt);
    if (!seconds) await this.news.newMessage(conversation, callerId, receiverId, true);
    return saved;
  }

  async findMessagesByConversation(
    conversationId: string,
    userId: string,
    page: number = 1,
    limit: number = 50,
  ): Promise<{ messages: Message[]; total: number }> {
    const at = Math.max(1, Math.floor(Number(page)) || 1);
    const most = Math.min(MOST_AT_ONCE, Math.max(1, Math.floor(Number(limit)) || 50));
    const [messages, total] = await this.messageRepository.findAndCount({
      where: { conversationId },
      relations: ['sender'],
      order: { createdAt: 'DESC' },
      skip: (at - 1) * most,
      take: most,
    });

    // Mark messages as delivered
    await this.messageRepository.update(
      {
        conversationId,
        receiverId: userId,
        status: In([MessageStatus.SENT]),
      },
      { status: MessageStatus.DELIVERED, deliveredAt: new Date() },
    );

    const reports = messages.length
      ? await this.messageRepository.manager.find(MessageReport, { where: { reportedById: userId, messageId: In(messages.map((m) => m.id)) }, select: { messageId: true } })
      : [];
    const reported = new Set(reports.map((r) => r.messageId));

    // Only who wrote it: the rest of their account is private.
    // A removed one keeps its place in the chat, without its words.
    const shown = (m: Message) => (m.removedAt ? { ...m, content: '', attachments: [] } : m);
    return { messages: messages.reverse().map((m) => ({ ...shown(m), reported: reported.has(m.id), sender: toPublicUser(m.sender) as Users })), total };
  }

  async markAsRead(messageId: string, userId: string): Promise<void> {
    await this.messageRepository.update(
      {
        id: messageId,
        receiverId: userId,
        status: In([MessageStatus.SENT, MessageStatus.DELIVERED]),
      },
      { status: MessageStatus.READ, readAt: new Date() },
    );
    const message = await this.messageRepository.findOne({
      where: { id: messageId, receiverId: userId },
      select: { id: true, conversationId: true },
    });
    if (message && !(await this.getUnreadCountByConversation(userId, message.conversationId)))
      await this.news.chatRead(message.conversationId, userId);
  }

  async markConversationAsRead(conversationId: string, userId: string): Promise<number> {
    const result = await this.messageRepository.update(
      {
        conversationId,
        receiverId: userId,
        status: In([MessageStatus.SENT, MessageStatus.DELIVERED]),
      },
      { status: MessageStatus.READ, readAt: new Date() },
    );
    await this.news.chatRead(conversationId, userId);
    return result.affected || 0;
  }

  // FIX: Count unread messages - include both SENT and DELIVERED
  async getUnreadCount(userId: string): Promise<number> {
    return await this.messageRepository.count({
      where: {
        receiverId: userId,
        status: In([MessageStatus.SENT, MessageStatus.DELIVERED]),
      },
    });
  }

  async getUnreadCountByConversation(userId: string, conversationId: string): Promise<number> {
    return await this.messageRepository.count({
      where: {
        receiverId: userId,
        conversationId,
        status: In([MessageStatus.SENT, MessageStatus.DELIVERED]),
      },
    });
  }

  async findById(id: string): Promise<Message> {
    const message = await this.messageRepository.findOne({
      where: { id },
      relations: ['sender', 'receiver'],
    });
    if (!message) {
      throw new NotFoundException('Message not found');
    }
    return message;
  }

  /** Someone came online: everything waiting for them has now arrived. Gives back the chats it was in. */
  async arrived(userId: string): Promise<{ conversationId: string; senderId: string }[]> {
    const { raw } = await this.messageRepository
      .createQueryBuilder()
      .update()
      .set({ status: MessageStatus.DELIVERED, deliveredAt: () => 'now()' })
      .where({ receiverId: userId, status: MessageStatus.SENT })
      .returning(['conversationId', 'senderId'])
      .execute();
    return [...new Map((raw as { conversationId: string; senderId: string }[]).map((r) => [r.conversationId, r])).values()];
  }

  async markDelivered(message: Message): Promise<void> {
    Object.assign(message, { status: MessageStatus.DELIVERED, deliveredAt: new Date() });
    await this.messageRepository.update(message.id, { status: message.status, deliveredAt: message.deliveredAt });
  }
}
