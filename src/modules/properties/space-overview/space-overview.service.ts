// modules/properties/space-overview/space-overview.service.ts
import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  CreateSpaceOverviewDto,
  UpdateSpaceOverviewDto,
} from '@/common/dto/space-overview.dto';
import { SpaceOverview } from '@entities/property/space-overview.entity';
import { Property } from '@entities/property/property.entity';

@Injectable()
export class SpaceOverviewService {
  constructor(
    @InjectRepository(SpaceOverview)
    private readonly spaceOverviewRepo: Repository<SpaceOverview>,
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
  ) {}

  /**
   * Create space overview for a property
   */
  async create(propertyId: string, dto: CreateSpaceOverviewDto) {
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) {
      throw new NotFoundException(`Property with ID ${propertyId} not found`);
    }

    const existing = await this.findByPropertyId(propertyId);
    if (existing) {
      throw new ConflictException(
        `Space overview already exists for property ${propertyId}. Use PUT to update instead.`,
      );
    }

    const spaceOverview = this.spaceOverviewRepo.create({
      ...dto,
      propertyId,
      property,
    });

    return this.spaceOverviewRepo.save(spaceOverview);
  }

  /**
   * Find space overview by property ID (returns null if not found)
   */
  async findByPropertyId(propertyId: string) {
    const spaceOverview = await this.spaceOverviewRepo.findOne({
      where: { propertyId },
      relations: ['property'],
    });

    // ✅ Return null instead of throwing error
    return spaceOverview;
  }

  /**
   * Update space overview (create if doesn't exist)
   */
  async update(propertyId: string, dto: UpdateSpaceOverviewDto) {
    let spaceOverview = await this.findByPropertyId(propertyId);

    if (!spaceOverview) {
      // Create new if doesn't exist
      const property = await this.propertyRepo.findOne({
        where: { id: propertyId },
      });
      if (!property) {
        throw new NotFoundException(`Property with ID ${propertyId} not found`);
      }

      spaceOverview = this.spaceOverviewRepo.create({
        ...dto,
        propertyId,
        property,
      });
    } else {
      // Update existing
      Object.assign(spaceOverview, dto);
    }

    return this.spaceOverviewRepo.save(spaceOverview);
  }

  /**
   * Delete space overview
   */
  async delete(propertyId: string) {
    const spaceOverview = await this.findByPropertyId(propertyId);
    if (spaceOverview) {
      await this.spaceOverviewRepo.remove(spaceOverview);
    }
    return { message: 'Space overview deleted successfully' };
  }

  /**
   * Check if space overview exists
   */
  async exists(propertyId: string): Promise<boolean> {
    const count = await this.spaceOverviewRepo.count({
      where: { propertyId },
    });
    return count > 0;
  }
}
