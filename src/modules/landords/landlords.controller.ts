// modules/landlords/landlords.controller.ts
import { Sees } from '@/modules/staff/staff-can';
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
  ForbiddenException,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { LandlordsService } from './landlords.service';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users, Role } from '@/database/entities';
import {
  BusinessDto,
  CreateLandlordDto,
  UpdateLandlordDto,
  LandlordResponseDto,
} from '@/common/dto/landlord.dto';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { toPublicLandlord } from '@/common/utils/public-views';

@ApiTags('Landlords')
@Controller('landlords')
export class LandlordsController {
  constructor(private readonly landlordsService: LandlordsService) {}

  @Post()
  @Roles([ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Create landlord profile' })
  @ApiResponse({
    status: 201,
    description: 'Landlord profile created successfully',
    type: LandlordResponseDto,
  })
  @ApiResponse({
    status: 400,
    description: 'Invalid input or profile already exists',
  })
  @ApiResponse({ status: 404, description: 'User not found' })
  async create(@Body() dto: CreateLandlordDto, @CurrentUser() user: Users) {
    // Ensure user can only create their own landlord profile
    if (dto.userId !== user.id) {
      throw new ForbiddenException(
        'You can only create a landlord profile for yourself',
      );
    }

    return this.landlordsService.create(dto);
  }

  @Get('profile')
  @Roles([ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Get current landlord profile' })
  @ApiResponse({
    status: 200,
    description: 'Profile retrieved successfully',
    type: LandlordResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Landlord profile not found' })
  async getProfile(@CurrentUser() user: Users) {
    const profile = await this.landlordsService.findByUserId(user.id);
    if (!profile) {
      throw new NotFoundException(
        'Landlord profile not found. Please create one first.',
      );
    }
    return profile;
  }

  @Get(':id')
  @Sees('landlords', { item: 'landlord' })
  @ApiOperation({ summary: 'Get landlord by ID' })
  @ApiResponse({
    status: 200,
    description: 'Landlord retrieved successfully',
    type: LandlordResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Landlord not found' })
  async findById(@Param('id') id: string, @CurrentUser() user: Users) {
    const landlord = await this.landlordsService.findById(id);
    // Full record (contact details, verification documents, management)
    // only for admins and the landlord themself.
    if (user.role === ROLE.ADMIN || landlord.userId === user.id) {
      return landlord;
    }
    return toPublicLandlord(landlord);
  }

  @Get()
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Get all landlords (Admin only)' })
  @ApiResponse({ status: 200, description: 'List of all landlords' })
  async findAll(
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 50,
    @Query('status') status?: string ,
  ) {
    return this.landlordsService.findAll(page, limit, status as any);
  }

  @Put('profile/business')
  @Roles([ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: "Change my agency's details" })
  updateBusiness(@CurrentUser() user: Users, @Body() dto: BusinessDto) {
    return this.landlordsService.updateBusiness(user.id, dto);
  }

  @Put('profile')
  @Roles([ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Update own landlord profile' })
  @ApiResponse({
    status: 200,
    description: 'Profile updated successfully',
    type: LandlordResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Landlord profile not found' })
  async updateSelfProfile(
    @CurrentUser() user: Users,
    @Body() dto: UpdateLandlordDto,
  ) {
    const landlord = await this.landlordsService.findByUserId(user.id);
    if (!landlord) {
      throw new NotFoundException('Landlord profile not found');
    }

    // Only allow limited fields for self-update
    const allowedUpdates: UpdateLandlordDto = {
      phoneNumber: dto.phoneNumber,
      country: dto.country,
      type: dto.type,
    };

    return this.landlordsService.updateSelf(landlord.id, allowedUpdates);
  }
}
