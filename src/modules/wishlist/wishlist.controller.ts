// modules/wishlist/wishlist.controller.ts
import {
  Body,
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Query,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { WishlistService } from './wishlist.service';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users } from '@/database/entities';
import {
  AddToWishlistDto,
  WishlistResponseDto,
  WishlistCheckResponseDto,
} from '@/common/dto/wishlist.dto';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';

@ApiTags('Wishlist')
@Controller('wishlist')
export class WishlistController {
  constructor(private readonly wishlistService: WishlistService) {}

  @Post()
  @Roles([ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Add property to wishlist' })
  @ApiResponse({
    status: 201,
    description: 'Property added to wishlist',
    type: WishlistResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Property not found' })
  @ApiResponse({ status: 409, description: 'Property already in wishlist' })
  async addToWishlist(
    @Body() dto: AddToWishlistDto,
    @CurrentUser() user: Users,
  ) {
    return this.wishlistService.addToWishlist(user.id, dto.propertyId);
  }

  @Delete(':propertyId')
  @Roles([ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT])
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove property from wishlist' })
  @ApiResponse({ status: 204, description: 'Property removed from wishlist' })
  @ApiResponse({ status: 404, description: 'Property not in wishlist' })
  async removeFromWishlist(
    @Param('propertyId') propertyId: string,
    @CurrentUser() user: Users,
  ) {
    await this.wishlistService.removeFromWishlist(user.id, propertyId);
  }

  @Get('check/:propertyId')
  @Roles([ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Check if property is in wishlist' })
  @ApiResponse({
    status: 200,
    description: 'Check result',
    type: WishlistCheckResponseDto,
  })
  async checkIsFavorited(
    @Param('propertyId') propertyId: string,
    @CurrentUser() user: Users,
  ) {
    return this.wishlistService.checkIsFavorited(user.id, propertyId);
  }

  @Get()
  @Roles([ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Get user wishlist (paginated)' })
  @ApiResponse({
    status: 200,
    description: 'Wishlist retrieved successfully',
  })
  async getUserWishlist(
    @CurrentUser() user: Users,
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 20,
  ) {
    return this.wishlistService.getUserWishlist(user.id, page, limit);
  }

  @Get('ids')
  @Roles([ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Get wishlist property IDs' })
  @ApiResponse({
    status: 200,
    description: 'Wishlist IDs retrieved successfully',
  })
  async getUserWishlistIds(@CurrentUser() user: Users) {
    return this.wishlistService.getUserWishlistIds(user.id);
  }

  @Get('count')
  @Roles([ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Get wishlist count' })
  @ApiResponse({
    status: 200,
    description: 'Wishlist count retrieved successfully',
  })
  async getWishlistCount(@CurrentUser() user: Users) {
    return { count: await this.wishlistService.getWishlistCount(user.id) };
  }

  @Delete()
  @Roles([ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Clear entire wishlist' })
  @ApiResponse({
    status: 200,
    description: 'Wishlist cleared successfully',
  })
  async clearWishlist(@CurrentUser() user: Users) {
    return this.wishlistService.clearWishlist(user.id);
  }
}
