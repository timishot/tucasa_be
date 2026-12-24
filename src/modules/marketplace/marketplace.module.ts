import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Users } from '@database/entities';
import { Conversation } from '@entities/message/conversation.entity';
import { MarketItem } from '@entities/marketplace/market-item.entity';
import { SavedItem } from '@entities/marketplace/saved-item.entity';
import { ChatModule } from '@/chat/chat.module';
import { MarketplaceController } from './marketplace.controller';
import { MarketplaceService } from './marketplace.service';

@Module({
  imports: [TypeOrmModule.forFeature([MarketItem, SavedItem, Users, Conversation]), ChatModule],
  controllers: [MarketplaceController],
  providers: [MarketplaceService],
  exports: [MarketplaceService],
})
export class MarketplaceModule {}
