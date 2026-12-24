

// chat/chat.module.ts
import { TenantsModule } from '@/modules/tenants/tenants.module';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CallsGateway } from './calls.gateway';
import { CallsService } from './calls.service';
import { ChatReader } from './chat-reader.entity';
import { ChatViewers } from './chat-viewers';
import { ChatGateway } from './chat-gateway';
import { MessageService } from './message.service';
import { ConversationService } from './conversation.service';
import { Message } from '@database/entities/message/message.entity';
import { Conversation } from '@database/entities/message/conversation.entity';
import { ChatController } from './chat.controller';
import { Property } from '@database/entities/property/property.entity';
import { Booking } from '@database/entities/booking/booking.entity';
import { QuickReply } from './quick-reply.entity';
import { QuickRepliesController } from './quick-replies.controller';
import { IdentityCheckModule } from '@/modules/identity-check/identity-check.module';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { AgentsModule } from '@/modules/agents/agents.module';

@Module({
  imports: [TypeOrmModule.forFeature([Message, Conversation, Property, Booking, QuickReply, ChatReader]), AgentsModule, IdentityCheckModule, NotificationsModule, TenantsModule],
  providers: [ChatGateway, ChatViewers, CallsGateway, CallsService, MessageService, ConversationService],
  controllers: [ChatController, QuickRepliesController],
  exports: [MessageService, ConversationService],
})
export class ChatModule {}