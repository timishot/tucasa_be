import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Users } from '@database/entities';
import { Notification } from '@entities/notification/notification.entity';
import { NotificationsController } from './notifications.controller';
import { MailModule } from '@/modules/mail/mail.module';
import { TwilioModule } from '@/modules/twilio/twilio.module';
import { NoticeSender } from './notice-sender.service';
import { NotificationsService } from './notifications.service';
import { TenantNewsService } from './tenant-news.service';

@Module({
  imports: [TypeOrmModule.forFeature([Notification, Users]), MailModule, TwilioModule],
  controllers: [NotificationsController],
  providers: [NoticeSender, NotificationsService, TenantNewsService],
  exports: [TenantNewsService, NotificationsService],
})
export class NotificationsModule {}
