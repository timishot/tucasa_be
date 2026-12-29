// // modules/properties/area/area.controller.ts
// import {
//   Body,
//   Controller,
//   Get,
//   Post,
//   Param,
//   Put,
//   Delete,
//   HttpCode,
//   HttpStatus,
// } from '@nestjs/common';
// import { ApiOperation, ApiTags, ApiResponse } from '@nestjs/swagger';
// import { AreaService } from './area.service';
// import { Roles } from '@thallesp/nestjs-better-auth';
// import { Roles as ROLE } from '@/lib/auth';
// import {
//   CreateAreaDto,
//   UpdateAreaDto,
//   AreaResponseDto,
// } from '@/common/dto/area.dto';
//
// @ApiTags('Area')
// @Controller('properties/:propertyId/area')
// export class AreaController {
//   constructor(private readonly areaService: AreaService) {}
//
//   @Post()
//   @Roles([ROLE.USER, ROLE.ADMIN])
//   @ApiOperation({ summary: 'Create area details for a property' })
//   @ApiResponse({
//     status: 201,
//     description: 'Area details created successfully',
//     type: AreaResponseDto,
//   })
//   @ApiResponse({ status: 404, description: 'Property not found' })
//   @ApiResponse({ status: 409, description: 'Area details already exist' })
//   async create(
//     @Param('propertyId') propertyId: string,
//     @Body() dto: CreateAreaDto,
//   ) {
//     return this.areaService.create(propertyId, dto);
//   }
//
//   @Get()
//   @ApiOperation({ summary: 'Get area details by property ID' })
//   @ApiResponse({
//     status: 200,
//     description: 'Area details retrieved successfully',
//     type: AreaResponseDto,
//   })
//   @ApiResponse({ status: 204, description: 'No area details found' })
//   async findByPropertyId(@Param('propertyId') propertyId: string) {
//     const area = await this.areaService.findByPropertyId(propertyId);
//
//     // ✅ Return 204 No Content if not found
//     if (!area) {
//       return {
//         statusCode: HttpStatus.NO_CONTENT,
//         message: 'No area details found for this property',
//         data: null,
//       };
//     }
//
//     return area;
//   }
//
//   @Put()
//   @Roles([ROLE.USER, ROLE.ADMIN])
//   @ApiOperation({ summary: 'Update area details' })
//   @ApiResponse({
//     status: 200,
//     description: 'Area details updated successfully',
//     type: AreaResponseDto,
//   })
//   async update(
//     @Param('propertyId') propertyId: string,
//     @Body() dto: UpdateAreaDto,
//   ) {
//     return this.areaService.update(propertyId, dto);
//   }
//
//   @Delete()
//   @Roles([ROLE.USER, ROLE.ADMIN])
//   @HttpCode(HttpStatus.NO_CONTENT)
//   @ApiOperation({ summary: 'Delete area details' })
//   @ApiResponse({
//     status: 204,
//     description: 'Area details deleted successfully',
//   })
//   async delete(@Param('propertyId') propertyId: string) {
//     return this.areaService.delete(propertyId);
//   }
// }


// modules/properties/area/area.controller.ts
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
} from '@nestjs/common';
import { ApiOperation, ApiTags, ApiResponse } from '@nestjs/swagger';
import { AreaService } from './area.service';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { OwnsProperty } from '@/common/guards/property-owner.guard';
import {
  CreateAreaDto,
  UpdateAreaDto,
  AreaResponseDto,
} from '@/common/dto/area.dto';

@ApiTags('Area')
@StaffCan('home_checks', { item: 'home', param: 'propertyId', did: ({ name }) => `Changed the listing of ${name}`, oncePerHour: true })
@UseInterceptors(HomePartAnswers, HomeEdits)
@Controller('properties/:propertyId/area')
export class AreaController {
  constructor(private readonly areaService: AreaService) {}

  @Post()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @ApiOperation({ summary: 'Create area details for a property' })
  @ApiResponse({
    status: 201,
    description: 'Area details created successfully',
    type: AreaResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Property not found' })
  @ApiResponse({ status: 409, description: 'Area details already exist' })
  async create(
    @Param('propertyId') propertyId: string,
    @Body() dto: CreateAreaDto,
  ) {
    return this.areaService.create(propertyId, dto);
  }

  @Get()
  @UseGuards(SeesHomeGuard)
  @ApiOperation({ summary: 'Get area details by property ID' })
  @ApiResponse({
    status: 200,
    description: 'Area details retrieved successfully',
    type: AreaResponseDto,
  })
  @ApiResponse({ status: 204, description: 'No area details found' })
  async findByPropertyId(@Param('propertyId') propertyId: string) {
    const area = await this.areaService.findByPropertyId(propertyId);

    if (!area) {
      return {
        statusCode: HttpStatus.NO_CONTENT,
        message: 'No area details found for this property',
        data: null,
      };
    }

    return area;
  }

  @Put()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @ApiOperation({ summary: 'Update area details' })
  @ApiResponse({
    status: 200,
    description: 'Area details updated successfully',
    type: AreaResponseDto,
  })
  async update(
    @Param('propertyId') propertyId: string,
    @Body() dto: UpdateAreaDto,
  ) {
    return this.areaService.update(propertyId, dto);
  }

  @Delete()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete area details' })
  @ApiResponse({
    status: 204,
    description: 'Area details deleted successfully',
  })
  async delete(@Param('propertyId') propertyId: string) {
    return this.areaService.delete(propertyId);
  }
}
