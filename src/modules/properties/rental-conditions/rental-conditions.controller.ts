// modules/properties/rental-conditions/rental-conditions.controller.ts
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
import { RentalConditionsService } from './rental-conditions.service';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { OwnsProperty } from '@/common/guards/property-owner.guard';
import {
  CreateRentalConditionsDto,
  UpdateRentalConditionsDto,
  RentalConditionsResponseDto,
} from '@/common/dto/rental-conditions.dto';

@ApiTags('Rental Conditions')
@StaffCan('home_checks', { item: 'home', param: 'propertyId', did: ({ name }) => `Changed the listing of ${name}`, oncePerHour: true })
@UseInterceptors(HomePartAnswers)
@Controller('properties/:propertyId/rental-conditions')
export class RentalConditionsController {
  constructor(
    private readonly rentalConditionsService: RentalConditionsService,
  ) {}

  @Post()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @ApiOperation({ summary: 'Create rental conditions for a property' })
  @ApiResponse({
    status: 201,
    description: 'Rental conditions created successfully',
    type: RentalConditionsResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Property not found' })
  @ApiResponse({
    status: 409,
    description: 'Rental conditions already exist for this property',
  })
  async create(
    @Param('propertyId') propertyId: string,
    @Body() dto: CreateRentalConditionsDto,
  ) {
    return this.rentalConditionsService.create(propertyId, dto);
  }

  @Get()
  @UseGuards(SeesHomeGuard)
  @ApiOperation({ summary: 'Get rental conditions by property ID' })
  @ApiResponse({
    status: 200,
    description: 'Rental conditions retrieved successfully',
    type: RentalConditionsResponseDto,
  })
  @ApiResponse({ status: 204, description: 'No rental conditions found' })
  async findByPropertyId(@Param('propertyId') propertyId: string) {
    const rentalConditions =
      await this.rentalConditionsService.findByPropertyId(propertyId);

    // ✅ Return 204 No Content if not found
    if (!rentalConditions) {
      return {
        statusCode: HttpStatus.NO_CONTENT,
        message: 'No rental conditions found for this property',
        data: null,
      };
    }

    return rentalConditions;
  }

  @Put()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @ApiOperation({ summary: 'Update rental conditions (creates if not exists)' })
  @ApiResponse({
    status: 200,
    description: 'Rental conditions updated successfully',
    type: RentalConditionsResponseDto,
  })
  async update(
    @Param('propertyId') propertyId: string,
    @Body() dto: UpdateRentalConditionsDto,
  ) {
    return this.rentalConditionsService.update(propertyId, dto);
  }

  @Delete()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete rental conditions' })
  @ApiResponse({
    status: 204,
    description: 'Rental conditions deleted successfully',
  })
  @ApiResponse({ status: 404, description: 'Rental conditions not found' })
  async delete(@Param('propertyId') propertyId: string) {
    return this.rentalConditionsService.delete(propertyId);
  }
}
