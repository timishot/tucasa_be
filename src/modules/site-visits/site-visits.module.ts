import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Users } from '@database/entities';
import { Property } from '@entities/property/property.entity';
import { SiteVisit } from '@entities/site-visit/site-visit.entity';
import { StaffDayOff } from '@entities/staff/staff-day-off.entity';
import { StaffMember } from '@entities/staff/staff-member.entity';
import { AgentsModule } from '@/modules/agents/agents.module';
import { MailModule } from '@/modules/mail/mail.module';
import { MinioModule } from '@/modules/minio/minio.module';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { PropertiesModule } from '@/modules/properties/properties.module';
import { StaffModule } from '@/modules/staff/staff.module';
import { TwilioModule } from '@/modules/twilio/twilio.module';
import { PayoutAccountsModule } from '@/modules/payout-accounts/payout-accounts.module';
import { PaystackModule } from '@/modules/providers/paystack/paystack.module';
import { VerificationModule } from '@/modules/verification/verification.module';
import { ListingVisitService } from './listing-visit.service';
import { TextsController } from './texts.controller';
import { HomeReviewService } from './home-review.service';
import { SiteVisitsController } from './site-visits.controller';
import { SiteVisitsService } from './site-visits.service';
import { VisitDeskController } from './visit-desk.controller';
import { VisitDeskService } from './visit-desk.service';
import { VisitNoticesService } from './visit-notices.service';
import { VisitRotaService } from './visit-rota.service';
import { VisitSweepService } from './visit-sweep.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([SiteVisit, Property, Users, StaffMember, StaffDayOff]),
    AgentsModule,
    MailModule,
    MinioModule,
    NotificationsModule,
    PropertiesModule,
    StaffModule,
    TwilioModule,
    PaystackModule,
    PayoutAccountsModule,
    VerificationModule,
  ],
  controllers: [SiteVisitsController, VisitDeskController, TextsController],
  providers: [VisitRotaService, VisitNoticesService, SiteVisitsService, VisitDeskService, VisitSweepService, HomeReviewService, ListingVisitService],
  exports: [SiteVisitsService, VisitDeskService, HomeReviewService],
})
export class SiteVisitsModule {}
