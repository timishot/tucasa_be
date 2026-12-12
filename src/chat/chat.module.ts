

// chat/chat.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChatGateway } from './chat-gateway';
import { MessageService } from './message.service';
import { ConversationService } from './conversation.service';
import { Message } from '@database/entities/message/message.entity';
import { Conversation } from '@database/entities/message/conversation.entity';
import { ChatController } from './chat.controller';
import { Property } from '@database/entities/property/property.entity';
import { Booking } from '@database/entities/booking/booking.entity';
import { AgentsModule } from '@/modules/agents/agents.module';

@Module({
  imports: [TypeOrmModule.forFeature([Message, Conversation, Property, Booking]), AgentsModule],
  providers: [ChatGateway, MessageService, ConversationService],
  controllers: [ChatController],
  exports: [MessageService, ConversationService],
})
export class ChatModule {}