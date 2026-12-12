// modules/viewings/viewings.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Booking } from '@entities/booking/booking.entity';
import { Payment } from '@entities/payments';
import { PropertyFlag, Viewing, ViewingSettings } from '@entities/viewing/viewing.entity';
import { DatabaseModule } from '@/database/database.module';
import { AgentsModule } from '@/modules/agents/agents.module';
import { MailModule } from '@/modules/mail/mail.module';
import { PaystackModule } from '@/modules/providers/paystack/paystack.module';
import { ViewingsController } from './viewings.controller';
import { ViewingsService } from './viewings.service';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    AgentsModule,
    MailModule,
    PaystackModule,
    TypeOrmModule.forFeature([Viewing, ViewingSettings, PropertyFlag, Booking, Payment]),
  ],
  controllers: [ViewingsController],
  providers: [ViewingsService],
  exports: [ViewingsService],
})
export class ViewingsModule {}
