import { lastValueFrom, of } from 'rxjs';
import { INTERCEPTORS_METADATA, GUARDS_METADATA } from '@nestjs/common/constants';
import { CustomFeesController } from '@/modules/properties/custom-fees/custom-fees.controller';
import { SeesHomeGuard } from '@/common/guards/sees-home.guard';
import { AmenitiesController } from '@/modules/properties/amenities/amenities.controller';
import { AreaController } from '@/modules/properties/area/area.controller';
import { ListingFlowController } from '@/modules/properties/listing-flow.controller';
import { MediaController } from '@/modules/properties/media/media.controller';
import { PropertiesController } from '@/modules/properties/properties.controller';
import { RentalConditionsController } from '@/modules/properties/rental-conditions/rental-conditions.controller';
import { RulesPreferencesController } from '@/modules/properties/rules-preferences/rules-preferences.controller';
import { SpaceOverviewController } from '@/modules/properties/space-overview/space-overview.controller';
import { Property } from '@entities/property/property.entity';
import { HomeAnswers, HomePartAnswers } from './home-answers.interceptor';

const as = (role: string) => ({ switchToHttp: () => ({ getRequest: () => ({ user: { id: 'me', role } }) }) }) as never;
const through = (i: HomeAnswers | HomePartAnswers, answer: unknown) => lastValueFrom(i.intercept(as('agent'), { handle: () => of(answer) }));

it("takes the landlord's account off a whole home", async () => {
  const home = Object.assign(new Property(), { id: 'h', landlord: { id: 'l', userId: 'u', payoutAccountNumber: '0123456789' } });
  expect(JSON.stringify(await through(new HomeAnswers(), home))).not.toContain('0123456789');
  expect(await through(new HomeAnswers(), { askedAt: 'now' })).toEqual({ askedAt: 'now' });
});

it('sends a part of a home without the home', async () => {
  expect(await through(new HomePartAnswers(), { id: 'm', imageUrls: [], property: { flat: 'Flat 9' } })).toEqual({ id: 'm', imageUrls: [] });
});

it('shows extra fees only to people who may see the home', () => {
  for (const read of ['findAll', 'findById'] as const) expect(Reflect.getMetadata(GUARDS_METADATA, CustomFeesController.prototype[read])).toContain(SeesHomeGuard);
});

it('is on every route that answers with a home, and its parts follow who may see it', () => {
  for (const c of [PropertiesController, ListingFlowController]) expect(Reflect.getMetadata(INTERCEPTORS_METADATA, c)).toContain(HomeAnswers);
  for (const c of [AmenitiesController, AreaController, MediaController, RentalConditionsController, RulesPreferencesController, SpaceOverviewController]) {
    expect(Reflect.getMetadata(INTERCEPTORS_METADATA, c)).toContain(HomePartAnswers);
    expect(Reflect.getMetadata(GUARDS_METADATA, c.prototype.findByPropertyId)).toContain(SeesHomeGuard);
  }
});
