

// chat/chat.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ChatGateway } from './chat-gateway';
import { MessageService } from './message.service';
import { ConversationService } from './conversation.service';
import { Message } from '@database/entities/message/message.entity';
import { Conversation } from '@database/entities/message/conversation.entity';
import { ChatController } from './chat.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Message, Conversation])],
  providers: [ChatGateway, MessageService, ConversationService],
  controllers: [ChatController],
  exports: [MessageService, ConversationService],
})
export class ChatModule {}