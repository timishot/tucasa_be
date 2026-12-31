import { Module, OnModuleInit } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import databaseConfig from './config/database.config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DatabaseModule } from '@database/database.module';
import mailConfig from './config/mail.config';
import { MailModule } from './modules/mail/mail.module';
import { SupportModule } from './modules/support/support.module';
import { MailService } from './modules/mail/mail.service';
import { AuthModule } from '@thallesp/nestjs-better-auth';
import { createAuthConfig } from '@/lib/auth';
import { Connection, DataSource } from 'typeorm';
import { UsersModule } from '@/modules/user/user.module';
import { LandlordsModule } from '@/modules/landords/landlords.module';
import { TenantsModule } from '@/modules/tenants/tenants.module';
import { ReviewsModule } from '@/modules/reviews/reviews.module';
import { PropertiesModule } from '@/modules/properties/properties.module';
import { IdentityCheckModule } from '@/modules/identity-check/identity-check.module';
import { VerificationModule } from '@/modules/verification/verification.module';
import minioConfig from '@/config/minio.config';
import { MinioModule } from '@/modules/minio/minio.module';
import { AmenitiesModule } from '@/modules/properties/amenities/amenities.module';
import { AreaModule } from '@/modules/properties/area/area.module';
import { CustomFeesModule } from '@/modules/properties/custom-fees/custom-fees.module';
import { MediaModule } from '@/modules/properties/media/media.module';
import { RentalConditionsModule } from '@/modules/properties/rental-conditions/rental-conditions.module';
import { RulesPreferencesModule } from '@/modules/properties/rules-preferences/rules-preferences.module';
import { SpaceOverviewModule } from '@/modules/properties/space-overview/space-overview.module';
import { AppGateway } from '@/app.gateway';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { UploadRoom } from '@/common/interceptors/upload-room.interceptor';
import { ManagementModule } from '@/modules/management/management.module';
import { AgentsModule } from '@/modules/agents/agents.module';
import { ViewingsModule } from '@/modules/viewings/viewings.module';
import { BookingModule } from '@/modules/booking/booking.module';
import { ChatModule } from '@/chat/chat.module';
import { WishlistModule } from '@/modules/wishlist/wishlist.module';
import { ChatGateway } from '@/chat/chat-gateway';
import { Twilio } from 'twilio';
import { TwilioModule } from './modules/twilio/twilio.module';
import { TwilioService } from './modules/twilio/twilio.service';
import { PaymentsModule } from '@/modules/payments/payments.module';
import { FinanceModule } from '@/modules/finance/finance.module';
import { AgreementsModule } from '@/modules/agreements/agreements.module';
import { MovingOutModule } from '@/modules/moving-out/moving-out.module';
import { RenewalsModule } from '@/modules/renewals/renewals.module';
import { CalendarModule } from '@/modules/calendar/calendar.module';
import { StaffModule } from '@/modules/staff/staff.module';
import { DeskModule } from '@/modules/desk/desk.module';
import { LivingDeskModule } from '@/modules/living/living-desk.module';
import { StaffTeamModule } from '@/modules/staff-team/staff-team.module';
import { PayoutAccountsModule } from '@/modules/payout-accounts/payout-accounts.module';
import { StaffMoneyModule } from '@/modules/staff-money/staff-money.module';
import { ApprovalsModule } from '@/modules/approvals/approvals.module';
import { SiteVisitsModule } from '@/modules/site-visits/site-visits.module';
import { RepairsModule } from '@/modules/repairs/repairs.module';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { MarketplaceModule } from '@/modules/marketplace/marketplace.module';
import { AccountModule } from '@/modules/account/account.module';
import { SearchModule } from '@/modules/search/search.module';
import { ScheduleModule } from '@nestjs/schedule';


@Module({
  imports: [
    ScheduleModule.forRoot(),
    ConfigModule.forRoot({
      isGlobal: true,
      load: [databaseConfig, mailConfig, minioConfig],
      envFilePath: '.env',
    }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (configService: ConfigService) => {
        console.log('🔌 Attempting to connect to PostgreSQL...');
        return configService.get('database')!;
      },
      inject: [ConfigService],
    }),
    DatabaseModule,
    AuthModule.forRootAsync({
      imports: [MailModule, ConfigModule, TwilioModule],
      useFactory: (mailService: MailService, twilioService: TwilioService) => {
        const authConfig = createAuthConfig(mailService, twilioService);
        return { auth: authConfig };
      },
      // DataSource only makes this wait for the migrations: better-auth checks the tables once, as it starts, and refuses every log-in if a column is missing.
      inject: [MailService, TwilioService, DataSource],
    }),
    UsersModule,
    SupportModule,
    ChatModule,
    BookingModule,
    LandlordsModule,
    TenantsModule,
    ReviewsModule,
    AgentsModule,
    ViewingsModule,
    MinioModule,
    AmenitiesModule,
    AreaModule,
    CustomFeesModule,
    MediaModule,
    RentalConditionsModule,
    RulesPreferencesModule,
    SpaceOverviewModule,
    PropertiesModule,
    VerificationModule,
    IdentityCheckModule,
    ManagementModule,
    TwilioModule,
    WishlistModule,
    MarketplaceModule,
    NotificationsModule,
    AccountModule,
    SearchModule,
    AgreementsModule,
    MovingOutModule,
    RenewalsModule,
    SiteVisitsModule,
    RepairsModule,
    CalendarModule,
    StaffModule,
    ApprovalsModule,
    StaffTeamModule,
    DeskModule,
    LivingDeskModule,
    PayoutAccountsModule,
    StaffMoneyModule,
    PaymentsModule,
    FinanceModule,
  ],
  controllers: [],
  providers: [{ provide: APP_INTERCEPTOR, useClass: UploadRoom }],
})
export class AppModule implements OnModuleInit {
  constructor(
    private connection: DataSource,
    private configService: ConfigService,
  ) {}

  async onModuleInit() {
    try {
      if (this.connection.isInitialized) {
        console.log('✅ PostgreSQL Connection: SUCCESS');
        console.log(
          `📦 Connected to database: ${this.connection.options.database}`,
        );
      }

      // Mail Configuration Status
      const mailConfig = this.configService.get('mail');
      if (mailConfig?.host && mailConfig?.user) {
        console.log('📧 Mail Service Configuration: SUCCESS');
      } else {
        console.log(
          '⚠️ Mail Service Configuration: INCOMPLETE - Missing configuration',
        );
      }
    } catch (error) {
      console.error('❌ Error during initialization:', error.message);
    }
  }
}
