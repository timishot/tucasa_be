// modules/properties/properties.module.ts (Updated)
import { forwardRef, Module } from '@nestjs/common';
import { PropertiesController } from './properties.controller';
import { PropertiesService } from './properties.service';
import { DatabaseModule } from '@/database/database.module';
import { SpaceOverviewModule } from './space-overview/space-overview.module';
import { AreaModule } from './area/area.module';
import { AmenitiesModule } from './amenities/amenities.module';
import { RentalConditionsModule } from './rental-conditions/rental-conditions.module';
import { RulesPreferencesModule } from './rules-preferences/rules-preferences.module';
import { MediaModule } from './media/media.module';
import { CustomFeesModule } from './custom-fees/custom-fees.module';
import { AgentsModule } from '@/modules/agents/agents.module';
import { StaffModule } from '@/modules/staff/staff.module';
import { MailModule } from '@/modules/mail/mail.module';
import { ListingFlowController } from './listing-flow.controller';
import { ListForMeService } from './list-for-me.service';
import { ListingFlowService } from './listing-flow.service';
import { AgreementsModule } from '@/modules/agreements/agreements.module';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { LivingModule } from '@/modules/living/living.module';
import { ReviewsModule } from '@/modules/reviews/reviews.module';
import { LandlordsModule } from '@/modules/landords/landlords.module';

@Module({
  imports: [
    DatabaseModule,
    forwardRef(() => LandlordsModule),
    SpaceOverviewModule,
    AreaModule,
    AmenitiesModule,
    RentalConditionsModule,
    RulesPreferencesModule,
    MediaModule,
    CustomFeesModule,
    NotificationsModule,
    AgreementsModule,
    AgentsModule,
    StaffModule,
    MailModule,
    ReviewsModule,
    LivingModule,
  ],
  controllers: [PropertiesController, ListingFlowController],
  providers: [PropertiesService, ListingFlowService, ListForMeService],
  exports: [PropertiesService, ListingFlowService, ListForMeService],
})
export class PropertiesModule {}
