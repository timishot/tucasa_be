import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CityRequest } from '@entities/search/city-request.entity';
import { SavedPlace } from '@entities/search/saved-place.entity';
import { SavedSearch, SavedSearchHome } from '@entities/search/saved-search.entity';
import { MailModule } from '@/modules/mail/mail.module';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { PropertiesModule } from '@/modules/properties/properties.module';
import { ReviewsModule } from '@/modules/reviews/reviews.module';
import { TwilioModule } from '@/modules/twilio/twilio.module';
import { CitiesService } from './cities.service';
import { HomeSearchService } from './home-search.service';
import { HomesController } from './homes.controller';
import { SavedPlacesService } from './saved-places.service';
import { SavedSearchesService } from './saved-searches.service';
import { SearchAlertsService } from './search-alerts.service';
import { SearchController } from './search.controller';

/** Finding homes, and what tenants keep about where they want to live: places, searches and cities. */
@Module({
  imports: [TypeOrmModule.forFeature([SavedPlace, SavedSearch, SavedSearchHome, CityRequest]), MailModule, NotificationsModule, PropertiesModule, ReviewsModule, TwilioModule],
  controllers: [SearchController, HomesController],
  providers: [SavedPlacesService, SavedSearchesService, SearchAlertsService, CitiesService, HomeSearchService],
})
export class SearchModule {}
