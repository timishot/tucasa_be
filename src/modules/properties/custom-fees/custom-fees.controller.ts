// modules/properties/custom-fees/custom-fees.controller.ts
import { StaffCan } from '@/modules/staff/staff-can';
import {
  Body,
  Controller,
  Get,
  Post,
  Param,
  Put,
  Delete,
  HttpCode,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import { ApiOperation, ApiTags, ApiResponse } from '@nestjs/swagger';
import { CustomFeesService } from './custom-fees.service';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { OwnsProperty } from '@/common/guards/property-owner.guard';
import { SeesHomeGuard } from '@/common/guards/sees-home.guard';
import {
  CreateCustomFeeDto,
  UpdateCustomFeeDto,
  CustomFeeResponseDto,
} from '@/common/dto/custom-fee.dto';

@ApiTags('Custom Fees')
@StaffCan('home_checks', { item: 'home_costs', param: 'rentalConditionId' })
@Controller('rental-conditions/:rentalConditionId/custom-fees')
export class CustomFeesController {
  constructor(private readonly customFeesService: CustomFeesService) {}

  @Post()
  @StaffCan('home_checks', { item: 'home_costs', param: 'rentalConditionId', did: ({ name, body }) => `Added ${body.name} to the extra fees of ${name}` })
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('rentalCondition', 'rentalConditionId', true)
  @ApiOperation({ summary: 'Create a custom fee for a rental condition' })
  @ApiResponse({
    status: 201,
    description: 'Custom fee created successfully',
    type: CustomFeeResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Rental conditions not found' })
  @ApiResponse({
    status: 409,
    description: 'Custom fee with this name already exists',
  })
  async create(
    @Param('rentalConditionId') rentalConditionId: string,
    @Body() dto: CreateCustomFeeDto,
  ) {
    return this.customFeesService.create(rentalConditionId, dto);
  }

  @Get()
  @UseGuards(SeesHomeGuard)
  @ApiOperation({ summary: 'Get all custom fees for a rental condition' })
  @ApiResponse({
    status: 200,
    description: 'Custom fees retrieved successfully',
    type: [CustomFeeResponseDto],
  })
  async findAll(@Param('rentalConditionId') rentalConditionId: string) {
    const customFees =
      await this.customFeesService.findByRentalConditionId(rentalConditionId);

    // ✅ Return empty array if no fees found
    return customFees;
  }

  @Get(':id')
  @UseGuards(SeesHomeGuard)
  @ApiOperation({ summary: 'Get a custom fee by ID' })
  @ApiResponse({
    status: 200,
    description: 'Custom fee retrieved successfully',
    type: CustomFeeResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Custom fee not found' })
  async findById(@Param('rentalConditionId') rentalConditionId: string, @Param('id') id: string) {
    return this.customFeesService.findIn(rentalConditionId, id);
  }

  @Put(':id')
  @StaffCan('home_checks', { item: 'home_fee', did: ({ name, part, body }) => `Changed ${part}${body.name && body.name !== part ? `, now ${body.name},` : ''} in the extra fees of ${name}` })
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('customFee', 'id', true)
  @ApiOperation({ summary: 'Update a custom fee' })
  @ApiResponse({
    status: 200,
    description: 'Custom fee updated successfully',
    type: CustomFeeResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Custom fee not found' })
  async update(@Param('id') id: string, @Body() dto: UpdateCustomFeeDto) {
    return this.customFeesService.update(id, dto);
  }

  @Delete(':id')
  @StaffCan('home_checks', { item: 'home_fee', did: ({ name, part }) => `Removed ${part} from the extra fees of ${name}` })
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('customFee', 'id', true)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete a custom fee' })
  @ApiResponse({ status: 204, description: 'Custom fee deleted successfully' })
  @ApiResponse({ status: 404, description: 'Custom fee not found' })
  async delete(@Param('id') id: string) {
    return this.customFeesService.delete(id);
  }

  @Delete()
  @StaffCan('home_checks', { item: 'home_costs', param: 'rentalConditionId', did: ({ name }) => `Removed all the extra fees of ${name}` })
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('rentalCondition', 'rentalConditionId', true)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete all custom fees for a rental condition' })
  @ApiResponse({
    status: 204,
    description: 'All custom fees deleted successfully',
  })
  async deleteAll(@Param('rentalConditionId') rentalConditionId: string) {
    return this.customFeesService.deleteByRentalConditionId(rentalConditionId);
  }
}
