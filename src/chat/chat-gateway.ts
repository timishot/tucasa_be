//
// import {
//   WebSocketGateway,
//   WebSocketServer,
//   SubscribeMessage,
//   MessageBody,
//   ConnectedSocket,
//   OnGatewayInit,
//   OnGatewayConnection,
//   OnGatewayDisconnect,
// } from '@nestjs/websockets';
// import { Server, Socket } from 'socket.io';
// import { Logger } from '@nestjs/common';
// import { MessageService } from './message.service';
// import { ConversationService } from './conversation.service';
//
// @WebSocketGateway({
//   cors: {
//     origin: ['http://localhost:3000', 'http://localhost:3001'],
//     credentials: true,
//     methods: ['GET', 'POST'],
//   },
//   namespace: 'chat',
//   transports: ['websocket', 'polling'],
// })
// export class ChatGateway
//   implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
// {
//   @WebSocketServer()
//   server: Server;
//
//   private readonly logger = new Logger(ChatGateway.name);
//   private userSockets: Map<string, string[]> = new Map();
//   private conversationRooms: Map<string, Set<string>> = new Map();
//
//   constructor(
//     private messageService: MessageService,
//     private conversationService: ConversationService,
//   ) {}
//
//   afterInit(server: Server) {
//     this.logger.log('✅ Chat WebSocket server initialized on namespace /chat');
//   }
//
//   handleConnection(client: Socket) {
//     const userId = client.handshake.auth.userId || client.handshake.query.userId;
//
//     this.logger.log(`🔌 Client connected: ${client.id}, userId: ${userId}`);
//
//     if (!userId) {
//       this.logger.warn(`⚠️ Client ${client.id} connected without userId, disconnecting`);
//       client.emit('error', { message: 'Authentication required' });
//       client.disconnect();
//       return;
//     }
//
//     // Store socket connection for user
//     const existingSockets = this.userSockets.get(userId) || [];
//     existingSockets.push(client.id);
//     this.userSockets.set(userId, existingSockets);
//
//     // Join user to their personal room for private messages
//     client.join(`user:${userId}`);
//
//     this.logger.log(`✅ User ${userId} connected with socket ${client.id}`);
//     this.logger.log(`📊 Active connections: ${this.userSockets.size}`);
//
//     // Send confirmation to client
//     client.emit('connected', {
//       userId,
//       socketId: client.id,
//       message: 'Connected to chat server',
//     });
//   }
//
//   handleDisconnect(client: Socket) {
//     this.logger.log(`🔌 Client disconnected: ${client.id}`);
//
//     // Remove socket from user mapping
//     for (const [userId, sockets] of this.userSockets.entries()) {
//       const index = sockets.indexOf(client.id);
//       if (index !== -1) {
//         sockets.splice(index, 1);
//         if (sockets.length === 0) {
//           this.userSockets.delete(userId);
//           this.logger.log(`👤 User ${userId} completely disconnected`);
//         } else {
//           this.userSockets.set(userId, sockets);
//           this.logger.log(`👤 User ${userId} has ${sockets.length} remaining connections`);
//         }
//         break;
//       }
//     }
//
//     // Remove from conversation rooms
//     for (const [conversationId, sockets] of this.conversationRooms.entries()) {
//       if (sockets.has(client.id)) {
//         sockets.delete(client.id);
//         if (sockets.size === 0) {
//           this.conversationRooms.delete(conversationId);
//         }
//         break;
//       }
//     }
//   }
//
//   @SubscribeMessage('send_message')
//   async handleSendMessage(
//     @MessageBody()
//     data: { conversationId: string; content: string; attachments?: any[] },
//     @ConnectedSocket() client: Socket,
//   ) {
//     try {
//       const userId = client.handshake.auth.userId;
//       this.logger.log(`📨 Message from ${userId} in conversation ${data.conversationId}`);
//       this.logger.log(`📝 Content: ${data.content?.substring(0, 50)}...`);
//
//       if (!userId) {
//         client.emit('error', { message: 'User not authenticated' });
//         return;
//       }
//
//       // Save message to database
//       const message = await this.messageService.createMessage({
//         conversationId: data.conversationId,
//         senderId: userId,
//         content: data.content,
//         attachments: data.attachments,
//       });
//
//       // Get conversation to find receiver
//       const conversation = await this.conversationService.findById(
//         data.conversationId,
//       );
//       const receiverId =
//         conversation.participantOneId === userId
//           ? conversation.participantTwoId
//           : conversation.participantOneId;
//
//       this.logger.log(`📤 Message receiver: ${receiverId}`);
//
//       // Update conversation last message
//       await this.conversationService.updateLastMessage(
//         data.conversationId,
//         data.content || '📎 Attachment',
//         new Date(),
//       );
//
//       // Emit to receiver if online
//       this.server.to(`user:${receiverId}`).emit('new_message', {
//         ...message,
//         conversationId: data.conversationId,
//         sender: {
//           id: userId,
//         },
//       });
//
//       // Also emit to conversation room for anyone in it
//       this.server.to(`conversation:${data.conversationId}`).emit('new_message', {
//         ...message,
//         conversationId: data.conversationId,
//       });
//
//       // Emit back to sender for confirmation
//       client.emit('message_sent', message);
//
//       return { success: true, message };
//     } catch (error) {
//       this.logger.error(`❌ Error sending message: ${error.message}`);
//       client.emit('error', { message: error.message });
//       return { success: false, error: error.message };
//     }
//   }
//
//   @SubscribeMessage('mark_read')
//   async handleMarkRead(
//     @MessageBody() data: { messageId: string; conversationId: string },
//     @ConnectedSocket() client: Socket,
//   ) {
//     try {
//       const userId = client.handshake.auth.userId;
//       this.logger.log(`👁️ User ${userId} marked message ${data.messageId} as read`);
//
//       await this.messageService.markAsRead(data.messageId, userId);
//
//       // Notify sender that message was read
//       const message = await this.messageService.findById(data.messageId);
//       if (message) {
//         this.server.to(`user:${message.senderId}`).emit('message_read', {
//           messageId: data.messageId,
//           conversationId: data.conversationId,
//         });
//
//         // Also notify in conversation room
//         this.server.to(`conversation:${data.conversationId}`).emit('message_read', {
//           messageId: data.messageId,
//           conversationId: data.conversationId,
//           userId: userId,
//         });
//       }
//
//       return { success: true };
//     } catch (error) {
//       this.logger.error(`❌ Error marking message as read: ${error.message}`);
//       return { success: false, error: error.message };
//     }
//   }
//
//   @SubscribeMessage('typing')
//   handleTyping(
//     @MessageBody() data: { conversationId: string; isTyping: boolean },
//     @ConnectedSocket() client: Socket,
//   ) {
//     const userId = client.handshake.auth.userId;
//     this.logger.log(`⌨️ User ${userId} ${data.isTyping ? 'started' : 'stopped'} typing`);
//
//     // Broadcast to conversation room
//     client.broadcast
//       .to(`conversation:${data.conversationId}`)
//       .emit('user_typing', {
//         userId,
//         isTyping: data.isTyping,
//       });
//
//     // Also send to user's personal room
//     const conversation = this.conversationService.findById(data.conversationId);
//     // We'll handle this differently - broadcast to all except sender
//     client.broadcast.emit('user_typing', {
//       userId,
//       isTyping: data.isTyping,
//       conversationId: data.conversationId,
//     });
//   }
//
//   @SubscribeMessage('join_conversation')
//   handleJoinConversation(
//     @MessageBody() data: { conversationId: string },
//     @ConnectedSocket() client: Socket,
//   ) {
//     const userId = client.handshake.auth.userId;
//     this.logger.log(`📥 Client ${client.id} (user ${userId}) joining conversation: ${data.conversationId}`);
//
//     client.join(`conversation:${data.conversationId}`);
//
//     // Track room membership
//     if (!this.conversationRooms.has(data.conversationId)) {
//       this.conversationRooms.set(data.conversationId, new Set());
//     }
//     this.conversationRooms.get(data.conversationId)?.add(client.id);
//
//     client.emit('joined_conversation', {
//       conversationId: data.conversationId,
//       success: true,
//     });
//   }
//
//   @SubscribeMessage('leave_conversation')
//   handleLeaveConversation(
//     @MessageBody() data: { conversationId: string },
//     @ConnectedSocket() client: Socket,
//   ) {
//     this.logger.log(`📤 Client ${client.id} leaving conversation: ${data.conversationId}`);
//     client.leave(`conversation:${data.conversationId}`);
//
//     // Remove from tracking
//     const room = this.conversationRooms.get(data.conversationId);
//     if (room) {
//       room.delete(client.id);
//       if (room.size === 0) {
//         this.conversationRooms.delete(data.conversationId);
//       }
//     }
//
//     client.emit('left_conversation', {
//       conversationId: data.conversationId,
//       success: true,
//     });
//   }
// }

// chat/chat-gateway.ts
import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  MessageBody,
  ConnectedSocket,
  OnGatewayInit,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import type { Namespace, Server, Socket } from 'socket.io';
import { Logger, type OnModuleDestroy } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuthService } from '@thallesp/nestjs-better-auth';
import { fromNodeHeaders } from 'better-auth/node';
import { ChatViewers } from './chat-viewers';
import { MessageService } from './message.service';
import { ConversationService } from './conversation.service';
import { Pace, tidyMessage } from './message-rules';
import { CHAT_SOCKET } from './socket-options';

/** How often we check that everyone connected is still logged in. */
const CHECK_EVERY_MS = 15_000;
const MESSAGES_A_MINUTE = 40;
/** Typing, reading and opening chats: far more than anyone does by hand. */
const EVENTS_A_MINUTE = 400;

@WebSocketGateway(CHAT_SOCKET)
export class ChatGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy
{
  @WebSocketServer()
  server: Server;

  private readonly logger = new Logger(ChatGateway.name);
  private userSockets: Map<string, string[]> = new Map();
  private conversationRooms: Map<string, Set<string>> = new Map();
  private readonly sends = new Pace(MESSAGES_A_MINUTE);
  private readonly events = new Pace(EVENTS_A_MINUTE);
  private checking?: NodeJS.Timeout;

  constructor(
    private messageService: MessageService,
    private conversationService: ConversationService,
    private authService: AuthService,
    private viewers: ChatViewers,
    private ds: DataSource,
  ) {}

  /** Closes the connection of anyone who was suspended, logged out or removed since they connected. */
  async dropLoggedOut() {
    this.sends.forget();
    this.events.forget();
    // With a namespace, Nest hands us the namespace rather than the whole server.
    const open = [...(this.server as unknown as Namespace).sockets.values()].filter((c) => c.data.sessionId);
    if (!open.length) return;
    try {
      const rows: { id: string }[] = await this.ds.query(
        `SELECT s."id" FROM "session" s JOIN "user" u ON u."id" = s."userId" WHERE s."id" = ANY($1::uuid[]) AND u."banned" IS NOT TRUE`,
        [[...new Set(open.map((c) => c.data.sessionId as string))]],
      );
      const good = new Set(rows.map((r) => r.id));
      for (const c of open) if (!good.has(c.data.sessionId)) c.disconnect(true);
    } catch (err) {
      this.logger.warn(`Could not check who is still logged in: ${err.message}`);
    }
  }

  onModuleDestroy() {
    clearInterval(this.checking);
  }

  /** Tells both people in a chat, and the landlord reading it along, who has it open. */
  private async sayWhoIsViewing(conversationId: string) {
    try {
      const c = await this.conversationService.findById(conversationId);
      const reader = await this.conversationService.readerOf(c);
      const rooms = [c.participantOneId, c.participantTwoId, reader?.id].filter(Boolean).map((id) => `user:${id}`);
      this.server.to(rooms).emit('chat_viewers', { conversationId, userIds: this.viewers.of(conversationId) });
    } catch (err) {
      this.logger.warn(`Could not say who is viewing ${conversationId}: ${err.message}`);
    }
  }

  private viewing(client: Socket, conversationId: string | null) {
    for (const id of this.viewers.set(client.id, client.data.userId, conversationId)) void this.sayWhoIsViewing(id);
  }

  /** The authenticated user id, set in handleConnection from the session. */
  private userIdOf(client: Socket): string | undefined {
    return client.data?.userId;
  }

  afterInit() {
    this.checking = setInterval(() => void this.dropLoggedOut(), CHECK_EVERY_MS);
    this.checking.unref();
    this.logger.log('✅ Chat WebSocket server initialized on namespace /chat');
  }

  async handleConnection(client: Socket) {
    // Identity comes from the better-auth session cookie sent with the
    // handshake, never from client-supplied fields (auth.userId / query).
    let userId: string | undefined;
    let sessionId: string | undefined;
    try {
      const session = await this.authService.api.getSession({
        headers: fromNodeHeaders(client.handshake.headers),
      });
      userId = session?.user?.id;
      sessionId = session?.session?.id;
    } catch (err) {
      this.logger.warn(
        `Session lookup failed for ${client.id}: ${err.message}`,
      );
    }

    if (!userId) {
      this.logger.warn(
        `⚠️ Client ${client.id} has no valid session, disconnecting`,
      );
      client.emit('error', { message: 'Authentication required' });
      client.disconnect(true);
      return;
    }

    client.data.userId = userId;
    client.data.sessionId = sessionId;
    const me = userId;
    client.use((_event, next) => {
      if (this.events.take(me)) next();
    });
    this.logger.log(`🔌 Client connected: ${client.id}, userId: ${userId}`);

    const existingSockets = this.userSockets.get(userId) || [];
    existingSockets.push(client.id);
    this.userSockets.set(userId, existingSockets);

    client.join(`user:${userId}`);

    this.logger.log(`✅ User ${userId} connected with socket ${client.id}`);
    this.logger.log(`📊 Active connections: ${this.userSockets.size}`);

    client.emit('connected', {
      userId,
      socketId: client.id,
      message: 'Connected to chat server',
    });

    // What was sent while they were away has reached them now.
    const at = new Date();
    for (const m of await this.messageService.arrived(userId)) this.server.to(`user:${m.senderId}`).emit('messages_delivered', { conversationId: m.conversationId, at });
  }

  handleDisconnect(client: Socket) {
    this.logger.log(`🔌 Client disconnected: ${client.id}`);
    this.viewing(client, null);

    for (const [userId, sockets] of this.userSockets.entries()) {
      const index = sockets.indexOf(client.id);
      if (index !== -1) {
        sockets.splice(index, 1);
        if (sockets.length === 0) {
          this.userSockets.delete(userId);
          this.logger.log(`👤 User ${userId} completely disconnected`);
        } else {
          this.userSockets.set(userId, sockets);
          this.logger.log(
            `👤 User ${userId} has ${sockets.length} remaining connections`,
          );
        }
        break;
      }
    }

    for (const [conversationId, sockets] of this.conversationRooms.entries()) {
      if (sockets.has(client.id)) {
        sockets.delete(client.id);
        if (sockets.size === 0) {
          this.conversationRooms.delete(conversationId);
        }
        break;
      }
    }
  }

  @SubscribeMessage('send_message')
  async handleSendMessage(
    @MessageBody()
    data: { conversationId: string; content: string; attachments?: any[] },
    @ConnectedSocket() client: Socket,
  ) {
    try {
      const userId = this.userIdOf(client);
      this.logger.log(
        `📨 Message from ${userId} in conversation ${data.conversationId}`,
      );

      if (!userId) {
        client.emit('error', { message: 'User not authenticated' });
        return;
      }

      if (!this.sends.take(userId)) throw new Error("You're sending messages too fast. Wait a minute, then try again.");
      const { content, attachments } = tidyMessage(data);

      const conversation = await this.conversationService.findForParticipant(
        data.conversationId,
        userId,
      );

      // Marketplace chats are between buyers and sellers, who don't need an ID check.
      if (!conversation.itemId) {
        try {
          await this.conversationService.assertMayWrite(userId, conversation.propertyId);
        } catch (err) {
          client.emit('error', { message: err.message, code: 'CHECKS_NEEDED' });
          return { success: false, error: err.message };
        }
      }

      // A landlord–tenant chat on an agent-run home pauses until the tenant pays.
      const agent = await this.conversationService.agentAnswersInstead(
        conversation.propertyId,
        conversation.participantOneId,
        conversation.participantTwoId,
      );
      if (agent) {
        client.emit('error', {
          message: `${agent.name ?? 'The agent'} answers about this home until the tenant pays. Message them instead.`,
          code: 'AGENT_ANSWERS',
        });
        return;
      }

      const message = await this.messageService.createMessage({
        conversationId: data.conversationId,
        senderId: userId,
        content,
        attachments,
      });

      const receiverId =
        conversation.participantOneId === userId
          ? conversation.participantTwoId
          : conversation.participantOneId;

      this.logger.log(`📤 Message receiver: ${receiverId}`);

      if (this.userSockets.has(receiverId)) await this.messageService.markDelivered(message);

      await this.conversationService.updateLastMessage(
        data.conversationId,
        content || '📎 Attachment',
        new Date(),
      );

      // Emit to receiver if online
      this.server.to(`user:${receiverId}`).emit('new_message', {
        ...message,
        conversationId: data.conversationId,
        sender: {
          id: userId,
        },
      });

      this.server
        .to(`conversation:${data.conversationId}`)
        .emit('new_message', {
          ...message,
          conversationId: data.conversationId,
        });

      client.emit('message_sent', message);

      return { success: true, message };
    } catch (error) {
      this.logger.error(`❌ Error sending message: ${error.message}`);
      client.emit('error', { message: error.message });
      return { success: false, error: error.message };
    }
  }

  @SubscribeMessage('mark_read')
  async handleMarkRead(
    @MessageBody() data: { messageId: string; conversationId: string },
    @ConnectedSocket() client: Socket,
  ) {
    try {
      const userId = this.userIdOf(client);
      this.logger.log(
        `👁️ User ${userId} marked message ${data.messageId} as read`,
      );

      if (!userId) return { success: false, error: 'User not authenticated' };

      const message = await this.messageService.findById(data.messageId);
      if (!message || message.receiverId !== userId) {
        return { success: false, error: 'Message not found' };
      }

      await this.messageService.markAsRead(data.messageId, userId);

      const payload = {
        messageId: data.messageId,
        conversationId: message.conversationId,
        userId,
        at: new Date(),
      };
      this.server.to(`user:${message.senderId}`).emit('message_read', payload);
      this.server
        .to(`conversation:${message.conversationId}`)
        .emit('message_read', payload);

      return { success: true };
    } catch (error) {
      this.logger.error(`❌ Error marking message as read: ${error.message}`);
      return { success: false, error: error.message };
    }
  }

  // NEW: Mark all messages in a conversation as read
  // @SubscribeMessage('mark_conversation_read')
  // async handleMarkConversationRead(
  //   @MessageBody() data: { conversationId: string },
  //   @ConnectedSocket() client: Socket,
  // ) {
  //   try {
  //     const userId = this.userIdOf(client);
  //     this.logger.log(`📚 User ${userId} marked conversation ${data.conversationId} as read`);
  //
  //     const count = await this.messageService.markConversationAsRead(
  //       data.conversationId,
  //       userId,
  //     );
  //
  //     // Get conversation to find sender
  //     const conversation = await this.conversationService.findById(data.conversationId);
  //     const otherUserId = conversation.participantOneId === userId
  //       ? conversation.participantTwoId
  //       : conversation.participantOneId;
  //
  //     // Notify the other user that all messages were read
  //     this.server.to(`user:${otherUserId}`).emit('conversation_read', {
  //       conversationId: data.conversationId,
  //       userId: userId,
  //       count: count,
  //     });
  //
  //     this.server.to(`conversation:${data.conversationId}`).emit('conversation_read', {
  //       conversationId: data.conversationId,
  //       userId: userId,
  //       count: count,
  //     });
  //
  //     // Also emit unread count update
  //     const unreadCount = await this.messageService.getUnreadCount(userId);
  //     this.server.to(`user:${userId}`).emit('unread_count_update', {
  //       count: unreadCount,
  //     });
  //
  //     return { success: true, count };
  //   } catch (error) {
  //     this.logger.error(`❌ Error marking conversation as read: ${error.message}`);
  //     return { success: false, error: error.message };
  //   }
  // }

  // chat/chat-gateway.ts (updated mark_conversation_read handler)
  // @SubscribeMessage('mark_conversation_read')
  // async handleMarkConversationRead(
  //   @MessageBody() data: { conversationId: string },
  //   @ConnectedSocket() client: Socket,
  // ) {
  //   try {
  //     const userId = this.userIdOf(client);
  //     this.logger.log(
  //       `📚 User ${userId} marked conversation ${data.conversationId} as read`,
  //     );
  //
  //     const count = await this.messageService.markConversationAsRead(
  //       data.conversationId,
  //       userId,
  //     );
  //
  //     this.logger.log(`✅ Marked ${count} messages as read`);
  //
  //     // Get conversation to find sender
  //     const conversation = await this.conversationService.findById(
  //       data.conversationId,
  //     );
  //     const otherUserId =
  //       conversation.participantOneId === userId
  //         ? conversation.participantTwoId
  //         : conversation.participantOneId;
  //
  //     // Notify the other user that all messages were read
  //     this.server.to(`user:${otherUserId}`).emit('conversation_read', {
  //       conversationId: data.conversationId,
  //       userId: userId,
  //       count: count,
  //     });
  //
  //     this.server
  //       .to(`conversation:${data.conversationId}`)
  //       .emit('conversation_read', {
  //         conversationId: data.conversationId,
  //         userId: userId,
  //         count: count,
  //       });
  //
  //     // FIX: Emit unread count update to the current user (single source of truth)
  //     const unreadCount = await this.messageService.getUnreadCount(userId);
  //     this.logger.log(
  //       `📊 Updated unread count for user ${userId}: ${unreadCount}`,
  //     );
  //     this.server.to(`user:${userId}`).emit('unread_count_update', {
  //       count: unreadCount,
  //     });
  //
  //     return { success: true, count };
  //   } catch (error) {
  //     this.logger.error(
  //       `❌ Error marking conversation as read: ${error.message}`,
  //     );
  //     return { success: false, error: error.message };
  //   }
  // }

  // chat/chat-gateway.ts (Updated mark_conversation_read handler)
  @SubscribeMessage('mark_conversation_read')
  async handleMarkConversationRead(
    @MessageBody() data: { conversationId: string },
    @ConnectedSocket() client: Socket,
  ) {
    try {
      const userId = this.userIdOf(client);
      this.logger.log(
        `📚 User ${userId} marked conversation ${data.conversationId} as read`,
      );

      if (!userId) return { success: false, error: 'User not authenticated' };

      const { conversation, readOnly } = await this.conversationService.findForReader(data.conversationId, userId);
      if (readOnly) {
        // The landlord has caught up with their agent's chat. Nothing in it was sent to them.
        const at = await this.conversationService.landlordRead(data.conversationId, userId);
        this.server.to([`user:${conversation.participantOneId}`, `user:${conversation.participantTwoId}`]).emit('landlord_read', { conversationId: data.conversationId, userId, at });
        return { success: true, count: 0 };
      }
      const otherUserId =
        conversation.participantOneId === userId
          ? conversation.participantTwoId
          : conversation.participantOneId;

      // Mark all messages as read
      const count = await this.messageService.markConversationAsRead(
        data.conversationId,
        userId,
      );

      this.logger.log(`✅ Marked ${count} messages as read`);

      // Notify the other user that all messages were read
      this.server.to(`user:${otherUserId}`).emit('conversation_read', {
        conversationId: data.conversationId,
        userId: userId,
        count: count,
        at: new Date(),
      });

      // Also emit to the conversation room
      this.server
        .to(`conversation:${data.conversationId}`)
        .emit('conversation_read', {
          conversationId: data.conversationId,
          userId: userId,
          count: count,
          at: new Date(),
        });

      // FIX: Get the updated unread count and emit it to the current user
      const unreadCount = await this.messageService.getUnreadCount(userId);
      this.logger.log(
        `📊 Updated unread count for user ${userId}: ${unreadCount}`,
      );

      // Emit to the user's personal room
      this.server.to(`user:${userId}`).emit('unread_count_update', {
        count: unreadCount,
      });

      // Also emit to the socket directly in case the user room isn't set up
      client.emit('unread_count_update', {
        count: unreadCount,
      });

      return { success: true, count, unreadCount };
    } catch (error) {
      this.logger.error(
        `❌ Error marking conversation as read: ${error.message}`,
      );
      client.emit('error', { message: error.message });
      return { success: false, error: error.message };
    }
  }

  @SubscribeMessage('typing')
  handleTyping(
    @MessageBody() data: { conversationId: string; isTyping: boolean },
    @ConnectedSocket() client: Socket,
  ) {
    const userId = this.userIdOf(client);
    this.logger.log(
      `⌨️ User ${userId} ${data.isTyping ? 'started' : 'stopped'} typing`,
    );

    if (!client.rooms.has(`conversation:${data.conversationId}`)) return;

    client.broadcast
      .to(`conversation:${data.conversationId}`)
      .emit('user_typing', {
        userId,
        isTyping: data.isTyping,
      });
  }

  @SubscribeMessage('join_conversation')
  async handleJoinConversation(
    @MessageBody() data: { conversationId: string },
    @ConnectedSocket() client: Socket,
  ) {
    const userId = this.userIdOf(client);
    if (!userId) return { success: false, error: 'User not authenticated' };

    try {
      await this.conversationService.findForReader(data.conversationId, userId);
    } catch (error) {
      this.logger.warn(
        `🚫 User ${userId} refused from conversation ${data.conversationId}: ${error.message}`,
      );
      client.emit('error', { message: error.message });
      return { success: false, error: error.message };
    }

    this.logger.log(
      `📥 Client ${client.id} (user ${userId}) joining conversation: ${data.conversationId}`,
    );

    client.join(`conversation:${data.conversationId}`);

    if (!this.conversationRooms.has(data.conversationId)) {
      this.conversationRooms.set(data.conversationId, new Set());
    }
    this.conversationRooms.get(data.conversationId)?.add(client.id);

    this.viewing(client, data.conversationId);

    client.emit('joined_conversation', {
      conversationId: data.conversationId,
      success: true,
    });
  }

  /** They switched to another tab or app, or came back. */
  @SubscribeMessage('looking_at')
  handleLookingAt(@MessageBody() data: { conversationId: string; looking: boolean }, @ConnectedSocket() client: Socket) {
    if (client.rooms.has(`conversation:${data.conversationId}`)) this.viewing(client, data.looking ? data.conversationId : null);
  }

  @SubscribeMessage('leave_conversation')
  handleLeaveConversation(
    @MessageBody() data: { conversationId: string },
    @ConnectedSocket() client: Socket,
  ) {
    this.logger.log(
      `📤 Client ${client.id} leaving conversation: ${data.conversationId}`,
    );
    client.leave(`conversation:${data.conversationId}`);
    if (this.viewers.isOpen(client.id, data.conversationId)) this.viewing(client, null);

    const room = this.conversationRooms.get(data.conversationId);
    if (room) {
      room.delete(client.id);
      if (room.size === 0) {
        this.conversationRooms.delete(data.conversationId);
      }
    }

    client.emit('left_conversation', {
      conversationId: data.conversationId,
      success: true,
    });
  }
}
