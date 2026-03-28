// modules/properties/rules-preferences/rules-preferences.controller.ts
import {
  Body,
  Controller,
  Get,
  Param,
  Put,
  Delete,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';

import { Roles } from '@thallesp/nestjs-better-auth';
import { Roles as ROLE } from '@/lib/auth'
import { UpdateRulesPreferencesDto } from '@/common/dto/rules-preferences.dto';
import { RulesPreferencesService } from '@/modules/rules-preferences/rules-preferences.service';

@ApiTags('Rules Preferences')
@Controller('properties/:propertyId/rules-preferences')
export class RulesPreferencesController {
  constructor(
    private readonly rulesPreferencesService: RulesPreferencesService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Get rules preferences by property ID' })
  async findByPropertyId(@Param('propertyId') propertyId: string) {
    return this.rulesPreferencesService.findByPropertyId(propertyId);
  }

  @Put()
  @Roles([ROLE.USER, ROLE.ADMIN])
  @ApiOperation({ summary: 'Update rules preferences' })
  async update(
    @Param('propertyId') propertyId: string,
    @Body() dto: UpdateRulesPreferencesDto,
  ) {
    return this.rulesPreferencesService.update(propertyId, dto);
  }

  @Delete()
  @Roles([ROLE.USER, ROLE.ADMIN])
  @ApiOperation({ summary: 'Delete rules preferences' })
  async delete(@Param('propertyId') propertyId: string) {
    return this.rulesPreferencesService.delete(propertyId);
  }
}
