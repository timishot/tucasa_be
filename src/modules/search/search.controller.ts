import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req } from '@nestjs/common';
import { AllowAnonymous, Roles } from '@thallesp/nestjs-better-auth';
import type { Request } from 'express';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Role } from '@/common/enums/role.enum';
import { AlertsDto, AskForAreaDto, AskForCityDto, EditPlaceDto, SavePlaceDto, SaveSearchDto } from '@/common/dto/search.dto';
import { Users } from '@database/entities';
import { CitiesService } from './cities.service';
import { SavedPlacesService } from './saved-places.service';
import { SavedSearchesService } from './saved-searches.service';

@Controller()
export class SearchController {
  constructor(
    private readonly places: SavedPlacesService,
    private readonly searches: SavedSearchesService,
    private readonly cities: CitiesService,
  ) {}

  @Get('saved-places')
  myPlaces(@CurrentUser() user: Users) {
    return this.places.list(user.id);
  }

  @Post('saved-places')
  addPlace(@CurrentUser() user: Users, @Body() dto: SavePlaceDto) {
    return this.places.add(user.id, dto);
  }

  @Patch('saved-places/:id')
  editPlace(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: EditPlaceDto) {
    return this.places.edit(user.id, id, dto);
  }

  @Delete('saved-places/:id')
  @HttpCode(204)
  removePlace(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.places.remove(user.id, id);
  }

  @Get('saved-searches')
  mySearches(@CurrentUser() user: Users) {
    return this.searches.list(user.id);
  }

  @Post('saved-searches')
  saveSearch(@CurrentUser() user: Users, @Body() dto: SaveSearchDto) {
    return this.searches.save(user, dto);
  }

  @Patch('saved-searches/:id')
  editSearch(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AlertsDto) {
    return this.searches.edit(user, id, dto);
  }

  @Post('saved-searches/:id/seen')
  @HttpCode(204)
  seenSearch(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.searches.seen(user.id, id);
  }

  @Delete('saved-searches/:id')
  @HttpCode(204)
  removeSearch(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.searches.remove(user.id, id);
  }

  @Get('cities')
  @AllowAnonymous()
  allCities(@Req() req: Request & { user?: Users }) {
    return this.cities.list(req.user);
  }

  @Post('cities/ask')
  @AllowAnonymous()
  askForCity(@Req() req: Request & { user?: Users }, @Body() dto: AskForCityDto) {
    const sender = (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() || req.ip || 'unknown';
    return this.cities.ask(dto, sender, req.user);
  }

  /** From someone setting up as a landlord. */
  @Post('cities/ask-for-homes')
  @Roles([Role.TENANT, Role.LANDLORD, Role.AGENT])
  askForHomes(@CurrentUser() user: Users, @Body() dto: AskForAreaDto) {
    return this.cities.askForHomes(dto, user);
  }
}
