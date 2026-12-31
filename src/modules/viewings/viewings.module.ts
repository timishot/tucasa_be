// modules/viewings/viewings.module.ts
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Booking } from '@entities/booking/booking.entity';
import { Payment } from '@entities/payments';
import { ChargeReport } from '@entities/viewing/charge-report.entity';
import { MissedVisit, VisitPause } from '@entities/viewing/missed-visit.entity';
import { PropertyFlag, Viewing, ViewingSettings } from '@entities/viewing/viewing.entity';
import { DatabaseModule } from '@/database/database.module';
import { AgentsModule } from '@/modules/agents/agents.module';
import { IdentityCheckModule } from '@/modules/identity-check/identity-check.module';
import { MailModule } from '@/modules/mail/mail.module';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { PaystackModule } from '@/modules/providers/paystack/paystack.module';
import { ChargeReportsService } from './charge-reports.service';
import { MissedVisitsService } from './missed-visits.service';
import { ViewingHostsService } from './viewing-hosts.service';
import { ViewingMoneyService } from './viewing-money.service';
import { ViewingFlagsService } from './viewing-flags.service';
import { ViewingTimesService } from './viewing-times.service';
import { ViewingSettingsService } from './viewing-settings.service';
import { ViewingsController } from './viewings.controller';
import { ViewingsService } from './viewings.service';

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    AgentsModule,
    MailModule,
    PaystackModule,
    IdentityCheckModule,
    NotificationsModule,
    TypeOrmModule.forFeature([Viewing, ViewingSettings, PropertyFlag, ChargeReport, MissedVisit, VisitPause, Booking, Payment]),
  ],
  controllers: [ViewingsController],
  providers: [ViewingsService, ViewingSettingsService, ViewingTimesService, ViewingFlagsService, ViewingMoneyService, ViewingHostsService, ChargeReportsService, MissedVisitsService],
  exports: [ViewingsService, ViewingFlagsService, ViewingMoneyService, ViewingHostsService, ChargeReportsService],
})
export class ViewingsModule {}
