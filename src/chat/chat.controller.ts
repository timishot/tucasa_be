// // chat/chat.controller.ts
// import {
//   Controller,
//   Get,
//   Post,
//   Body,
//   Param,
//   UseGuards,
//   Request,
//   Query,
//   HttpStatus,
//   HttpCode,
//   NotFoundException,
// } from '@nestjs/common';
// import { MessageService } from './message.service';
// import { ConversationService } from './conversation.service';
// import {
//   SendMessageDto,
//   CreateConversationDto,
// } from '@/common/dto/message.dto';
// import { AuthGuard } from '@thallesp/nestjs-better-auth';
import { toChatItem, toPublicUser } from '@/common/utils/public-views';
//
// @Controller('chat')
// @UseGuards(AuthGuard)
// export class ChatController {
//   constructor(
//     private messageService: MessageService,
//     private conversationService: ConversationService,
//   ) {}
//
//   @Post('conversations')
//   async createConversation(
//     @Request() req,
//     @Body() data: CreateConversationDto,
//   ) {
//     const userId = req.user.id;
//     console.log(`📝 Creating conversation for user ${userId} with participant ${data.participantTwoId} on property ${data.propertyId}`);
//
//     const conversation = await this.conversationService.createOrGet({
//       participantOneId: userId,
//       participantTwoId: data.participantTwoId,
//       propertyId: data.propertyId,
//     });
//
//     console.log(`✅ Conversation created: ${conversation.id}`);
//     return conversation;
//   }
//
//   @Get('conversations')
//   async getUserConversations(@Request() req) {
//     const userId = req.user.id;
//     const conversations = await this.conversationService.getUserConversations(userId);
//
//     // Add unread count and other participant info
//     const enrichedConversations = await Promise.all(
//       conversations.map(async (conv) => {
//         const otherParticipant =
//           conv.participantOneId === userId
//             ? conv.participantTwo
//             : conv.participantOne;
//         const unreadCount = await this.messageService.getUnreadCountByConversation(
//           userId,
//           conv.id,
//         );
//         return {
//           ...conv,
//           otherParticipant,
//           unreadCount,
//         };
//       }),
//     );
//
//     return enrichedConversations;
//   }
//
//   @Get('conversations/:conversationId')
//   async getConversation(
//     @Request() req,
//     @Param('conversationId') conversationId: string,
//   ) {
//     const userId = req.user.id;
//     const conversation = await this.conversationService.findById(conversationId);
//
//     if (!conversation) {
//       throw new NotFoundException('Conversation not found');
//     }
//
//     const otherParticipant =
//       conversation.participantOneId === userId
//         ? conversation.participantTwo
//         : conversation.participantOne;
//
//     return {
//       ...conversation,
//       otherParticipant,
//     };
//   }
//
//   @Get('conversations/:conversationId/messages')
//   async getMessages(
//     @Request() req,
//     @Param('conversationId') conversationId: string,
//     @Query('page') page: number = 1,
//     @Query('limit') limit: number = 50,
//   ) {
//     const userId = req.user.id;
//     console.log(`📥 Fetching messages for conversation ${conversationId}`);
//
//     const result = await this.messageService.findMessagesByConversation(
//       conversationId,
//       userId,
//       page,
//       limit,
//     );
//
// //     return result;
//   }
//
//   @Post('messages/:messageId/read')
//   async markMessageRead(@Request() req, @Param('messageId') messageId: string) {
//     const userId = req.user.id;
//     await this.messageService.markAsRead(messageId, userId);
//     return { success: true };
//   }
//
//   @Get('unread/count')
//   async getUnreadCount(@Request() req) {
//     const userId = req.user.id;
//     const count = await this.messageService.getUnreadCount(userId);
//     return { count };
//   }
// }

// chat/chat.controller.ts
import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  UseGuards,
  Request,
  Query,
  HttpStatus,
  HttpCode,
} from '@nestjs/common';
import { MessageService } from './message.service';
import { ConversationService } from './conversation.service';
import {
  SendMessageDto,
  CreateConversationDto,
} from '@/common/dto/message.dto';
import { AuthGuard } from '@thallesp/nestjs-better-auth';

@Controller('chat')
@UseGuards(AuthGuard)
export class ChatController {
  constructor(
    private messageService: MessageService,
    private conversationService: ConversationService,
  ) {}

  @Post('conversations')
  async createConversation(
    @Request() req,
    @Body() data: CreateConversationDto,
  ) {
    const userId = req.user.id;
    console.log(
      `📝 Creating conversation for user ${userId} with participant ${data.participantTwoId} on property ${data.propertyId}`,
    );

    // Agent-run homes: tenants are put through to the agent until they pay.
    const conversation = await this.conversationService.open(userId, data);

    console.log(`✅ Conversation created: ${conversation.id}`);
    return conversation;
  }

  @Get('conversations')
  async getUserConversations(@Request() req) {
    const userId = req.user.id;
    const conversations =
      await this.conversationService.getUserConversations(userId);

    const enrichedConversations = await Promise.all(
      conversations.map(async (conv) => {
        const otherParticipant =
          conv.participantOneId === userId
            ? conv.participantTwo
            : conv.participantOne;
        const unreadCount =
          await this.messageService.getUnreadCountByConversation(
            userId,
            conv.id,
          );
        return {
          ...conv,
          // Participants' contact details/DOB/ban state stay private.
          participantOne: toPublicUser(conv.participantOne),
          participantTwo: toPublicUser(conv.participantTwo),
          otherParticipant: toPublicUser(otherParticipant),
          item: toChatItem(conv.item),
          unreadCount,
        };
      }),
    );

    return enrichedConversations;
  }

  @Get('conversations/:conversationId')
  async getConversation(
    @Request() req,
    @Param('conversationId') conversationId: string,
  ) {
    const userId = req.user.id;
    const conversation = await this.conversationService.findForParticipant(
      conversationId,
      userId,
    );

    const otherParticipant =
      conversation.participantOneId === userId
        ? conversation.participantTwo
        : conversation.participantOne;

    return {
      ...conversation,
      participantOne: toPublicUser(conversation.participantOne),
      participantTwo: toPublicUser(conversation.participantTwo),
      item: toChatItem(conversation.item),
      otherParticipant: toPublicUser(otherParticipant),
    };
  }

  @Get('conversations/:conversationId/messages')
  async getMessages(
    @Request() req,
    @Param('conversationId') conversationId: string,
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 50,
  ) {
    const userId = req.user.id;
    await this.conversationService.findForParticipant(conversationId, userId);

    const result = await this.messageService.findMessagesByConversation(
      conversationId,
      userId,
      page,
      limit,
    );

    return result;
  }

  @Post('messages/:messageId/read')
  async markMessageRead(@Request() req, @Param('messageId') messageId: string) {
    const userId = req.user.id;
    await this.messageService.markAsRead(messageId, userId);
    return { success: true };
  }

  // NEW: Mark all messages in a conversation as read
  @Post('conversations/:conversationId/read')
  async markConversationRead(
    @Request() req,
    @Param('conversationId') conversationId: string,
  ) {
    const userId = req.user.id;
    const count = await this.messageService.markConversationAsRead(
      conversationId,
      userId,
    );
    return { success: true, count };
  }

  @Get('unread/count')
  async getUnreadCount(@Request() req) {
    const userId = req.user.id;
    const count = await this.messageService.getUnreadCount(userId);
    return { count };
  }
}
