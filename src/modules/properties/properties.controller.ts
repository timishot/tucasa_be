// modules/properties/properties.controller.ts
import { StaffCan, Sees } from '@/modules/staff/staff-can';
import { AgentsService } from '@/modules/agents/agents.service';
import { ReviewsService } from '@/modules/reviews/reviews.service';
import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Delete,
  Query,
  UseInterceptors,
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
import { OptionalAuth, Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { OwnsProperty } from '@/common/guards/property-owner.guard';
import { LandlordsService } from '@/modules/landords/landlords.service';
import { HomeAnswers } from '@/common/interceptors/home-answers.interceptor';
import { toOpenProperty, toPublicProperty, toRunnersHome } from '@/common/utils/public-views';
import { PropertyStatus } from '@entities/property/property.entity';


@ApiTags('Properties')
@UseInterceptors(HomeAnswers)
@StaffCan('home_checks', { item: 'home', did: ({ name }) => (name ? `Changed the listing of ${name}` : null), oncePerHour: true })
@Controller('properties')
export class PropertiesController {
  constructor(
    private readonly propertiesService: PropertiesService,
    private readonly landlordsService: LandlordsService, // ✅ Inject LandlordsService
    private readonly reviews: ReviewsService,
    private readonly agents: AgentsService,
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
      onSite: !isAdmin,
    });
    if (isAdmin) return result;
    const ratings = await this.reviews.ratings(result.data.map((p) => p.landlordId));
    return { ...result, data: result.data.map((p) => ({ ...toPublicProperty(p), landlordRating: ratings.get(p.landlordId) ?? null })) };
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

    const mine = await this.propertiesService.findByLandlord(landlord.id, page, limit);
    return { ...mine, data: mine.data.map((home) => toRunnersHome(home, user)) };
  }

  /** Open to everyone, so a shared link works before logging in. They get less than people who are logged in. */
  @Get(':id')
  @OptionalAuth()
  @Sees('properties', { item: 'home' })
  @ApiOperation({ summary: 'Get property by ID' })
  @ApiResponse({
    status: 200,
    description: 'Property retrieved successfully',
    type: PropertyResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Property not found' })
  async findById(@Param('id') id: string, @CurrentUser() user?: Users) {
    const property = await this.propertiesService.findById(id);
    const isAdmin = user?.role === ROLE.ADMIN;
    const isOwner = !!user && property.landlord?.userId === user.id;
    if (isAdmin || isOwner) return toRunnersHome((await this.propertiesService.withNames([property]))[0], user);
    // The agent who listed a home, or looks after it, sees it before it's live too.
    if (user?.role === ROLE.AGENT && (await this.agents.homesOf(user.id)).includes(id)) return toRunnersHome(property, user);

    // Drafts / pending / inactive listings are visible to their owner and
    // admins only. Rented ones stay readable (tenants' booking pages).
    if (
      property.status !== PropertyStatus.RENTED &&
      (property.status !== PropertyStatus.PUBLISHED || property.landlord?.user?.banned)
    ) {
      throw new NotFoundException('Property not found');
    }
    if (!user) return toOpenProperty(property);
    if (user.role === ROLE.TENANT) void this.propertiesService.seen(id, user.id).catch(() => undefined);
    return toPublicProperty(property);
  }

  @Get(':id/figures')
  @Sees('properties', { item: 'home' })
  @Roles([ROLE.LANDLORD, ROLE.ADMIN])
  @OwnsProperty('property', 'id')
  @ApiOperation({ summary: 'Views this month, saves and waiting requests' })
  figures(@Param('id', ParseUUIDPipe) id: string) {
    return this.propertiesService.figures(id);
  }

  @Put(':id')
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'id', true)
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
    @CurrentUser() user: Users,
  ) {
    return this.propertiesService.update(id, dto, user.role === ROLE.ADMIN ? undefined : user.id);
  }

  @Put(':id/publish')
  @Roles([ROLE.LANDLORD, ROLE.AGENT])
  @OwnsProperty('property', 'id', true)
  @ApiOperation({ summary: 'Publish property' })
  @ApiResponse({ status: 200, description: 'Property published successfully' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  async publish(@Param('id') id: string, @CurrentUser() user: Users) {
    return this.propertiesService.publish(id, user);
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
  @OwnsProperty('property', 'id', true)
  @ApiOperation({ summary: 'Delete property' })
  @ApiResponse({ status: 200, description: 'Property deleted successfully' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  async delete(@Param('id') id: string) {
    return this.propertiesService.delete(id);
  }
}
