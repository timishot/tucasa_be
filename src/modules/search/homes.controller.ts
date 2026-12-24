import { Controller, Get, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AllowAnonymous, Roles } from '@thallesp/nestjs-better-auth';
import { FindHomesDto, HomePinsDto, HomesByIdDto, SuggestDto } from '@/common/dto/search.dto';
import { Role } from '@/common/enums/role.enum';
import { HomeSearchService } from './home-search.service';

/** Homes on TuCasa, for tenants looking for one. Landlords, agents and staff search their own lists instead. */
@ApiTags('homes')
@Controller('homes')
export class HomesController {
  constructor(private readonly homes: HomeSearchService) {}

  @Get()
  @Roles([Role.TENANT])
  byId(@Query() q: HomesByIdDto) {
    return this.homes.cards(q.ids);
  }

  @Get('search')
  @Roles([Role.TENANT])
  search(@Query() q: FindHomesDto) {
    return this.homes.find(q);
  }

  @Get('pins')
  @Roles([Role.TENANT])
  pins(@Query() q: HomePinsDto) {
    return this.homes.pins(q);
  }

  /** Names of places only, so it works before signing in. */
  @Get('places')
  @AllowAnonymous()
  places(@Query() { q }: SuggestDto) {
    return this.homes.suggest(q);
  }
}
