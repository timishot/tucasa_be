// modules/properties/space-overview/space-overview.controller.ts
import { StaffCan } from '@/modules/staff/staff-can';
import { SeesHomeGuard } from '@/common/guards/sees-home.guard';
import { HomePartAnswers } from '@/common/interceptors/home-answers.interceptor';
import { HomeEdits } from '../home-edits';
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
  NotFoundException,
} from '@nestjs/common';
import { ApiOperation, ApiTags, ApiResponse } from '@nestjs/swagger';
import { SpaceOverviewService } from './space-overview.service';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { OwnsProperty } from '@/common/guards/property-owner.guard';
import {
  CreateSpaceOverviewDto,
  UpdateSpaceOverviewDto,
  SpaceOverviewResponseDto,
} from '@/common/dto/space-overview.dto';

@ApiTags('Space Overview')
@StaffCan('home_checks', { item: 'home', param: 'propertyId', did: ({ name }) => `Changed the listing of ${name}`, oncePerHour: true })
@UseInterceptors(HomePartAnswers, HomeEdits)
@Controller('properties/:propertyId/space-overview')
export class SpaceOverviewController {
  constructor(private readonly spaceOverviewService: SpaceOverviewService) {}

  @Post()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @ApiOperation({ summary: 'Create space overview for a property' })
  @ApiResponse({
    status: 201,
    description: 'Space overview created successfully',
    type: SpaceOverviewResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Property not found' })
  @ApiResponse({ status: 409, description: 'Space overview already exists' })
  async create(
    @Param('propertyId') propertyId: string,
    @Body() dto: CreateSpaceOverviewDto,
  ) {
    return this.spaceOverviewService.create(propertyId, dto);
  }

  @Get()
  @UseGuards(SeesHomeGuard)
  @ApiOperation({ summary: 'Get space overview by property ID' })
  @ApiResponse({
    status: 200,
    description: 'Space overview retrieved successfully',
    type: SpaceOverviewResponseDto,
  })
  @ApiResponse({ status: 204, description: 'No space overview found' })
  async findByPropertyId(@Param('propertyId') propertyId: string) {
    const spaceOverview =
      await this.spaceOverviewService.findByPropertyId(propertyId);

    // ✅ Return 204 No Content if not found
    if (!spaceOverview) {
      return {
        statusCode: HttpStatus.NO_CONTENT,
        message: 'No space overview found for this property',
        data: null,
      };
    }

    return spaceOverview;
  }

  @Put()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @ApiOperation({ summary: 'Update space overview' })
  @ApiResponse({
    status: 200,
    description: 'Space overview updated successfully',
    type: SpaceOverviewResponseDto,
  })
  async update(
    @Param('propertyId') propertyId: string,
    @Body() dto: UpdateSpaceOverviewDto,
  ) {
    return this.spaceOverviewService.update(propertyId, dto);
  }

  @Delete()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete space overview' })
  @ApiResponse({
    status: 204,
    description: 'Space overview deleted successfully',
  })
  async delete(@Param('propertyId') propertyId: string) {
    return this.spaceOverviewService.delete(propertyId);
  }
}
