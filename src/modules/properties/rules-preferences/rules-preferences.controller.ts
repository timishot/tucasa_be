// modules/properties/rules-preferences/rules-preferences.controller.ts
import { StaffCan } from '@/modules/staff/staff-can';
import { SeesHomeGuard } from '@/common/guards/sees-home.guard';
import { HomePartAnswers } from '@/common/interceptors/home-answers.interceptor';
import {
  UseGuards,
  UseInterceptors,
  Body,
  Controller,
  Get,
  Post,
  Param,
  Put,
  Delete,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiOperation, ApiTags, ApiResponse } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { OwnsProperty } from '@/common/guards/property-owner.guard';
import {
  CreateRulesPreferencesDto,
  UpdateRulesPreferencesDto,
  RulesPreferencesResponseDto,
} from '@/common/dto/rules-preferences.dto';
import { RulesPreferencesService } from './rules-preferences.service';

@ApiTags('Rules Preferences')
@StaffCan('home_checks', { item: 'home', param: 'propertyId', did: ({ name }) => `Changed the listing of ${name}`, oncePerHour: true })
@UseInterceptors(HomePartAnswers)
@Controller('properties/:propertyId/rules-preferences')
export class RulesPreferencesController {
  constructor(
    private readonly rulesPreferencesService: RulesPreferencesService,
  ) {}

  @Post()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @ApiOperation({ summary: 'Create rules preferences for a property' })
  @ApiResponse({
    status: 201,
    description: 'Rules preferences created successfully',
    type: RulesPreferencesResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Property not found' })
  @ApiResponse({
    status: 409,
    description: 'Rules preferences already exist for this property',
  })
  async create(
    @Param('propertyId') propertyId: string,
    @Body() dto: CreateRulesPreferencesDto,
  ) {
    return this.rulesPreferencesService.create(propertyId, dto);
  }

  @Get()
  @UseGuards(SeesHomeGuard)
  @ApiOperation({ summary: 'Get rules preferences by property ID' })
  @ApiResponse({
    status: 200,
    description: 'Rules preferences retrieved successfully',
    type: RulesPreferencesResponseDto,
  })
  @ApiResponse({ status: 204, description: 'No rules preferences found' })
  async findByPropertyId(@Param('propertyId') propertyId: string) {
    const rulesPreferences =
      await this.rulesPreferencesService.findByPropertyId(propertyId);

    // ✅ Return 204 No Content if not found
    if (!rulesPreferences) {
      return {
        statusCode: HttpStatus.NO_CONTENT,
        message: 'No rules preferences found for this property',
        data: null,
      };
    }

    return rulesPreferences;
  }

  @Put()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @ApiOperation({ summary: 'Update rules preferences (creates if not exists)' })
  @ApiResponse({
    status: 200,
    description: 'Rules preferences updated successfully',
    type: RulesPreferencesResponseDto,
  })
  async update(
    @Param('propertyId') propertyId: string,
    @Body() dto: UpdateRulesPreferencesDto,
  ) {
    return this.rulesPreferencesService.update(propertyId, dto);
  }

  @Delete()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete rules preferences' })
  @ApiResponse({
    status: 204,
    description: 'Rules preferences deleted successfully',
  })
  @ApiResponse({ status: 404, description: 'Rules preferences not found' })
  async delete(@Param('propertyId') propertyId: string) {
    return this.rulesPreferencesService.delete(propertyId);
  }
}
