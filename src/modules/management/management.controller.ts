// modules/management/management.controller.ts
import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  UseGuards,
  HttpCode,
  HttpStatus,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ManagementService } from './management.service';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users } from '@/database/entities';
import {
  CreateManagementDto,
  UpdateManagementDto,
  ManagementResponseDto,
} from '@/common/dto/management.dto';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';

@ApiTags('Management')
@Controller('management')
export class ManagementController {
  constructor(private readonly managementService: ManagementService) {}

  @Post()
  @Roles([ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Create management preference' })
  @ApiResponse({
    status: 201,
    description: 'Management preference created successfully',
    type: ManagementResponseDto,
  })
  @ApiResponse({ status: 404, description: 'User not found' })
  @ApiResponse({
    status: 409,
    description: 'Management preference already exists',
  })
  async create(@Body() dto: CreateManagementDto, @CurrentUser() user: Users) {
    // Ensure user can only create their own management preference
    if (dto.userId !== user.id) {
      throw new ForbiddenException(
        'You can only create management preference for yourself',
      );
    }

    return this.managementService.create(dto);
  }

  @Get('profile')
  @Roles([ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Get current user management preference' })
  @ApiResponse({
    status: 200,
    description: 'Management preference retrieved successfully',
    type: ManagementResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Management preference not found' })
  async getProfile(@CurrentUser() user: Users) {
    const management = await this.managementService.findByUserId(user.id);
    if (!management) {
      throw new NotFoundException('Management preference not found');
    }
    return management;
  }

  @Get(':userId')
  @Roles([ROLE.ADMIN])
  @ApiOperation({
    summary: 'Get management preference by user ID (Admin only)',
  })
  @ApiResponse({
    status: 200,
    description: 'Management preference retrieved successfully',
    type: ManagementResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Management preference not found' })
  async findByUserId(@Param('userId') userId: string) {
    const management = await this.managementService.findByUserId(userId);
    if (!management) {
      throw new NotFoundException(
        `Management preference for user ${userId} not found`,
      );
    }
    return management;
  }

  @Put()
  @Roles([ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Update current user management preference' })
  @ApiResponse({
    status: 200,
    description: 'Management preference updated successfully',
    type: ManagementResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Management preference not found' })
  async update(@CurrentUser() user: Users, @Body() dto: UpdateManagementDto) {
    return this.managementService.update(user.id, dto);
  }

  @Delete()
  @Roles([ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT])
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete current user management preference' })
  @ApiResponse({
    status: 204,
    description: 'Management preference deleted successfully',
  })
  async delete(@CurrentUser() user: Users) {
    await this.managementService.delete(user.id);
  }
}
