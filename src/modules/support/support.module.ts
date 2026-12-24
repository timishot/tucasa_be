import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MailModule } from '../mail/mail.module';
import { SupportController } from './support.controller';
import { SupportMessage, SupportReply } from './support-message.entity';
import { SupportService } from './support.service';

@Module({
  imports: [TypeOrmModule.forFeature([SupportMessage, SupportReply]), MailModule, ConfigModule],
  controllers: [SupportController],
  providers: [SupportService],
})
export class SupportModule {}
