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
import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import {
  Message,
  MessageStatus,
  MessageType,
} from '@database/entities/message/message.entity';
import { ConversationService } from './conversation.service';

@Injectable()
export class MessageService {
  constructor(
    @InjectRepository(Message)
    private messageRepository: Repository<Message>,
    private conversationService: ConversationService,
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

    return await this.messageRepository.save(message);
  }

  async findMessagesByConversation(
    conversationId: string,
    userId: string,
    page: number = 1,
    limit: number = 50,
  ): Promise<{ messages: Message[]; total: number }> {
    const [messages, total] = await this.messageRepository.findAndCount({
      where: { conversationId },
      relations: ['sender'],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    // Mark messages as delivered
    await this.messageRepository.update(
      {
        conversationId,
        receiverId: userId,
        status: In([MessageStatus.SENT]),
      },
      { status: MessageStatus.DELIVERED },
    );

    return { messages: messages.reverse(), total };
  }

  async markAsRead(messageId: string, userId: string): Promise<void> {
    await this.messageRepository.update(
      {
        id: messageId,
        receiverId: userId,
        status: In([MessageStatus.SENT, MessageStatus.DELIVERED]),
      },
      { status: MessageStatus.READ },
    );
  }

  async markConversationAsRead(conversationId: string, userId: string): Promise<number> {
    const result = await this.messageRepository.update(
      {
        conversationId,
        receiverId: userId,
        status: In([MessageStatus.SENT, MessageStatus.DELIVERED]),
      },
      { status: MessageStatus.READ },
    );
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
}