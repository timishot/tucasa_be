// modules/properties/properties.controller.ts
import {
  Body,
  Controller,
  Get,
  Param,
  Post,
  Put,
  Delete,
  Query,
  UseGuards,
  NotFoundException,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { PropertiesService } from './properties.service';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users } from '@/database/entities';
import {
  CreatePropertyDto,
  UpdatePropertyDto,
  PropertyResponseDto,
} from '@/common/dto/property.dto';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { OwnsProperty } from '@/common/guards/property-owner.guard';
import { LandlordsService } from '@/modules/landords/landlords.service';
import { toPublicProperty } from '@/common/utils/public-views';
import { PropertyStatus } from '@entities/property/property.entity';


@ApiTags('Properties')
@Controller('properties')
export class PropertiesController {
  constructor(
    private readonly propertiesService: PropertiesService,
    private readonly landlordsService: LandlordsService, // ✅ Inject LandlordsService
  ) {}

  @Post()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @ApiOperation({ summary: 'Create a property' })
  @ApiResponse({
    status: 201,
    description: 'Property created successfully',
    type: PropertyResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Landlord profile not found' })
  async create(@Body() dto: CreatePropertyDto, @CurrentUser() user: Users) {
    // Get the landlord profile for the authenticated user
    const landlord = await this.landlordsService.findByUserId(user.id);

    if (!landlord) {
      throw new NotFoundException(
        'Landlord profile not found. Please create a landlord profile first.',
      );
    }

    // Use the landlord's ID from the profile
    dto.landlordId = landlord.id;

    return this.propertiesService.create(dto);
  }

  @Get()
  @Roles([ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @ApiOperation({ summary: 'Get all properties' })
  @ApiResponse({
    status: 200,
    description: 'Properties retrieved successfully',
  })
  async findAll(
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 50,
    @Query('status') status?: string,
    @Query('lga') lga?: string,
    @Query('minPrice') minPrice?: number,
    @Query('maxPrice') maxPrice?: number,
    @Query('landlordId') landlordId?: string, // ← ADD
    @CurrentUser() user?: Users,
  ) {
    const isAdmin = user?.role === ROLE.ADMIN;
    const result = await this.propertiesService.findAll(page, limit, {
      // Only admins may browse drafts/archived listings here; owners see
      // their own unpublished properties through GET /properties/my.
      status: (isAdmin ? status : PropertyStatus.PUBLISHED) as any,
      lga,
      minPrice,
      maxPrice,
      landlordId,
    });
    if (isAdmin) return result;
    return { ...result, data: result.data.map(toPublicProperty) };
  }

  @Get('my')
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @ApiOperation({ summary: 'Get my properties' })
  @ApiResponse({
    status: 200,
    description: 'Properties retrieved successfully',
    type: PropertyResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Landlord profile not found' })
  async getMyProperties(
    @CurrentUser() user: Users,
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 50,
  ) {
    const landlord = await this.landlordsService.findByUserId(user.id);

    if (!landlord) {
      throw new NotFoundException(
        'Landlord profile not found. Please create a landlord profile first.',
      );
    }

    return this.propertiesService.findByLandlord(landlord.id, page, limit);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Get property by ID' })
  @ApiResponse({
    status: 200,
    description: 'Property retrieved successfully',
    type: PropertyResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Property not found' })
  async findById(@Param('id') id: string, @CurrentUser() user: Users) {
    const property = await this.propertiesService.findById(id);
    const isAdmin = user.role === ROLE.ADMIN;
    const isOwner = property.landlord?.userId === user.id;
    if (isAdmin || isOwner) return property;

    // Drafts / pending / inactive listings are visible to their owner and
    // admins only. Rented ones stay readable (tenants' booking pages).
    if (
      property.status !== PropertyStatus.PUBLISHED &&
      property.status !== PropertyStatus.RENTED
    ) {
      throw new NotFoundException('Property not found');
    }
    return toPublicProperty(property);
  }

  @Put(':id')
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'id')
  @ApiOperation({ summary: 'Update property' })
  @ApiResponse({
    status: 200,
    description: 'Property updated successfully',
    type: PropertyResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Property not found' })
  async update(
    @Param('id') id: string,
    @Body() dto: UpdatePropertyDto,
  ) {
    return this.propertiesService.update(id, dto);
  }

  @Put(':id/publish')
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'id')
  @ApiOperation({ summary: 'Publish property' })
  @ApiResponse({ status: 200, description: 'Property published successfully' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  async publish(@Param('id') id: string) {
    return this.propertiesService.publish(id);
  }

  @Put(':id/archive')
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'id')
  @ApiOperation({ summary: 'Archive property' })
  @ApiResponse({ status: 200, description: 'Property archived successfully' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  async archive(@Param('id') id: string) {
    return this.propertiesService.archive(id);
  }

  @Delete(':id')
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'id')
  @ApiOperation({ summary: 'Delete property' })
  @ApiResponse({ status: 200, description: 'Property deleted successfully' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  async delete(@Param('id') id: string) {
    return this.propertiesService.delete(id);
  }
}
