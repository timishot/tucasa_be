// modules/properties/amenities/amenities.controller.ts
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
import { AmenitiesService } from './amenities.service';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { OwnsProperty } from '@/common/guards/property-owner.guard';
import {
  CreateAmenitiesDto,
  UpdateAmenitiesDto,
  AmenitiesResponseDto,
} from '@/common/dto/amenities.dto';

@ApiTags('Amenities')
@StaffCan('home_checks', { item: 'home', param: 'propertyId', did: ({ name }) => `Changed the listing of ${name}`, oncePerHour: true })
@UseInterceptors(HomePartAnswers)
@Controller('properties/:propertyId/amenities')
export class AmenitiesController {
  constructor(private readonly amenitiesService: AmenitiesService) {}

  @Post()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @ApiOperation({ summary: 'Create amenities for a property' })
  @ApiResponse({
    status: 201,
    description: 'Amenities created successfully',
    type: AmenitiesResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Property not found' })
  @ApiResponse({
    status: 409,
    description: 'Amenities already exist for this property',
  })
  async create(
    @Param('propertyId') propertyId: string,
    @Body() dto: CreateAmenitiesDto,
  ) {
    return this.amenitiesService.create(propertyId, dto);
  }

  @Get()
  @UseGuards(SeesHomeGuard)
  @ApiOperation({ summary: 'Get amenities by property ID' })
  @ApiResponse({
    status: 200,
    description: 'Amenities retrieved successfully',
    type: AmenitiesResponseDto,
  })
  @ApiResponse({ status: 204, description: 'No amenities found' })
  async findByPropertyId(@Param('propertyId') propertyId: string) {
    const amenities = await this.amenitiesService.findByPropertyId(propertyId);

    // ✅ Return 204 No Content if not found
    if (!amenities) {
      return {
        statusCode: HttpStatus.NO_CONTENT,
        message: 'No amenities found for this property',
        data: null,
      };
    }

    return amenities;
  }

  @Put()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @ApiOperation({ summary: 'Update amenities (creates if not exists)' })
  @ApiResponse({
    status: 200,
    description: 'Amenities updated successfully',
    type: AmenitiesResponseDto,
  })
  async update(
    @Param('propertyId') propertyId: string,
    @Body() dto: UpdateAmenitiesDto,
  ) {
    return this.amenitiesService.update(propertyId, dto);
  }

  @Delete()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete amenities' })
  @ApiResponse({ status: 204, description: 'Amenities deleted successfully' })
  @ApiResponse({ status: 404, description: 'Amenities not found' })
  async delete(@Param('propertyId') propertyId: string) {
    return this.amenitiesService.delete(propertyId);
  }
}
