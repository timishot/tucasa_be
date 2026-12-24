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
import { toChatItem, toPublicProperty, toPublicUser } from '@/common/utils/public-views';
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
import { Conversation } from '@database/entities/message/conversation.entity';
import { ChatViewers } from './chat-viewers';
import { MessageService } from './message.service';
import { callServers } from './call-relay';
import { CallsService } from './calls.service';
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
    private calls: CallsService,
    private viewers: ChatViewers,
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
    const userId: string = req.user.id;
    const [own, alongside] = await Promise.all([this.conversationService.getUserConversations(userId), this.conversationService.readAlong(userId)]);
    const views = await Promise.all([
      ...own.map((c) => this.view(c, userId)),
      ...alongside.map(async ({ conversation: c, agentId, agentName }) => ({
        ...(await this.view(c, userId, agentId)),
        readOnly: { agentName, tenantPaid: await this.conversationService.tenantPaid(c, agentId) },
      })),
    ]);
    const when = (c: Pick<Conversation, 'lastMessageAt' | 'updatedAt'>) => new Date(c.lastMessageAt ?? c.updatedAt).getTime();
    return views.sort((a, b) => when(b) - when(a));
  }

  @Get('conversations/:conversationId')
  async getConversation(@Request() req, @Param('conversationId') conversationId: string) {
    const { conversation, readOnly } = await this.conversationService.findForReader(conversationId, req.user.id);
    if (!readOnly) return this.view(conversation, req.user.id);
    const along = await this.conversationService.readerOf(conversation);
    return { ...(await this.view(conversation, req.user.id, along?.agentId)), readOnly: { agentName: along?.agentName ?? null, tenantPaid: !!along && (await this.conversationService.tenantPaid(conversation, along.agentId)) } };
  }

  /** What one person sees of a chat. `side` is whose side of it they see: their own, or their agent's when reading along. */
  private async view(c: Conversation, userId: string, side = userId) {
    const reader = side === userId ? await this.conversationService.readerOf(c) : null;
    return {
      ...c,
      // Contact details, birthdays and the home's private parts stay with their owners.
      participantOne: toPublicUser(c.participantOne),
      participantTwo: toPublicUser(c.participantTwo),
      otherParticipant: toPublicUser(c.participantOneId === side ? c.participantTwo : c.participantOne),
      property: c.property && toPublicProperty(c.property),
      item: toChatItem(c.item),
      unreadCount: side === userId ? await this.messageService.getUnreadCountByConversation(userId, c.id) : 0,
      viewing: this.viewers.of(c.id).filter((id) => id !== userId),
      /** The landlord who can read this along. */
      reader: reader && { id: reader.id, name: reader.name, tenantPaid: await this.conversationService.tenantPaid(c, reader.agentId), seenAt: await this.conversationService.readUpTo(c.id, reader.id) },
      readOnly: null as { agentName: string | null; tenantPaid: boolean } | null,
    };
  }

  /** Whether to show the Call button. */
  @Get('conversations/:conversationId/call')
  async mayCall(@Request() req, @Param('conversationId') conversationId: string) {
    const conversation = await this.conversationService.findForParticipant(conversationId, req.user.id);
    return { can: !!callServers(req.user.id) && (await this.calls.allowed(conversation)) };
  }

  @Get('conversations/:conversationId/messages')
  async getMessages(
    @Request() req,
    @Param('conversationId') conversationId: string,
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 50,
  ) {
    const userId = req.user.id;
    await this.conversationService.findForReader(conversationId, userId);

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
