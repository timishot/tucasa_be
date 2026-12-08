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
  ],
  controllers: [PropertiesController],
  providers: [PropertiesService],
  exports: [PropertiesService],
})
export class PropertiesModule {}
