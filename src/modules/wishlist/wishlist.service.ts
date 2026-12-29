// modules/wishlist/wishlist.service.ts
import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Wishlist } from '@entities/wishlist/wishlist.entity';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { toClosedHome, toPublicProperty } from '@/common/utils/public-views';
import { PagedResponseDto } from '@/common/dto/paged.response.dto';

@Injectable()
export class WishlistService {
  constructor(
    @InjectRepository(Wishlist)
    private readonly wishlistRepo: Repository<Wishlist>,
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
  ) {}

  /**
   * Add property to user's wishlist
   */
  async addToWishlist(userId: string, propertyId: string): Promise<Wishlist> {
    // Check if property exists
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
      relations: ['landlord', 'landlord.user'],
    });

    if (!property || !this.isOpen(property)) {
      throw new NotFoundException(`Property with ID ${propertyId} not found`);
    }

    // Check if already in wishlist
    const existing = await this.wishlistRepo.findOne({
      where: { userId, propertyId },
    });

    if (existing) {
      throw new ConflictException('Property already in wishlist');
    }

    // Add to wishlist
    const wishlist = this.wishlistRepo.create({
      userId,
      propertyId,
    });

    const saved = await this.wishlistRepo.save(wishlist);

    // ✅ Fetch with relations and handle null case
    const result = await this.wishlistRepo.findOne({
      where: { id: saved.id },
      relations: ['property', 'property.media', 'property.spaceOverview', 'property.landlord', 'property.landlord.user'],
    });

    if (!result) {
      throw new NotFoundException('Failed to retrieve saved wishlist item');
    }

    return this.shown(result);
  }

  /** Homes anyone logged in can open: live ones, and rented ones. */
  private isOpen(home: Property): boolean {
    return home.status === PropertyStatus.RENTED || (home.status === PropertyStatus.PUBLISHED && !home.landlord?.user?.banned);
  }

  /** A saved home as anyone else sees it. One that has left the site is only named. */
  private shown(saved: Wishlist): Wishlist {
    const home = saved.property;
    return { ...saved, property: (home && (this.isOpen(home) ? toPublicProperty(home) : toClosedHome(home))) as Property };
  }

  /**
   * Remove property from wishlist
   */
  async removeFromWishlist(userId: string, propertyId: string): Promise<void> {
    const wishlist = await this.wishlistRepo.findOne({
      where: { userId, propertyId },
    });

    if (!wishlist) {
      throw new NotFoundException('Property not in wishlist');
    }

    await this.wishlistRepo.remove(wishlist);
  }

  /**
   * Check if property is in user's wishlist
   */
  async checkIsFavorited(
    userId: string,
    propertyId: string,
  ): Promise<{ isFavorited: boolean; wishlistId?: string }> {
    const wishlist = await this.wishlistRepo.findOne({
      where: { userId, propertyId },
    });

    return {
      isFavorited: !!wishlist,
      wishlistId: wishlist?.id,
    };
  }

  /**
   * Get user's wishlist (paginated)
   */
  async getUserWishlist(
    userId: string,
    page: number = 1,
    limit: number = 20,
  ): Promise<PagedResponseDto<Wishlist>> {
    if (page < 1) page = 1;
    if (limit < 1 || limit > 100) limit = 50;

    const [wishlists, total] = await this.wishlistRepo.findAndCount({
      where: { userId },
      relations: [
        'property',
        'property.media',
        'property.spaceOverview',
        'property.area',
        'property.amenities',
        'property.rentalConditions',
        'property.landlord',
        'property.landlord.user',
      ],
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });

    return PagedResponseDto.of(wishlists.map((w) => this.shown(w)), total, page, limit);
  }

  /**
   * Get user's wishlist property IDs (for quick lookup)
   */
  async getUserWishlistIds(userId: string): Promise<string[]> {
    const wishlists = await this.wishlistRepo.find({
      where: { userId },
      select: ['propertyId'],
    });

    return wishlists.map((w) => w.propertyId);
  }

  /**
   * Clear entire wishlist
   */
  async clearWishlist(userId: string): Promise<{ deletedCount: number }> {
    const result = await this.wishlistRepo.delete({ userId });
    return { deletedCount: result.affected || 0 };
  }

  /**
   * Get wishlist count for user
   */
  async getWishlistCount(userId: string): Promise<number> {
    return this.wishlistRepo.count({ where: { userId } });
  }

  /**
   * Get users who favorited a property (for analytics)
   */
  async getPropertyFavorites(propertyId: string): Promise<number> {
    return this.wishlistRepo.count({ where: { propertyId } });
  }
}
