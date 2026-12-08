// modules/properties/properties.service.ts
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { PagedResponseDto } from '@/common/dto/paged.response.dto';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import {
  CreatePropertyDto,
  UpdatePropertyDto,
} from '@/common/dto/property.dto';

@Injectable()
export class PropertiesService {
  constructor(
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
    @InjectRepository(Landlord)
    private readonly landlordRepo: Repository<Landlord>,
  ) {}

  /**
   * Create a new property
   */
  async create(dto: CreatePropertyDto) {
    // Validate UUID format
    if (!this.isValidUUID(dto.landlordId)) {
      throw new BadRequestException('Invalid landlord ID format');
    }

    const landlord = await this.landlordRepo.findOne({
      where: { id: dto.landlordId },
      relations: ['user'],
    });

    if (!landlord) {
      throw new NotFoundException(
        `Landlord with ID ${dto.landlordId} not found`,
      );
    }

    const property = this.propertyRepo.create({
      ...dto,
      landlord,
      status: PropertyStatus.DRAFT,
    });

    return this.propertyRepo.save(property);
  }

  /**
   * Find property by ID with all relations
   */
  async findById(id: string) {
    // Validate UUID format
    if (!this.isValidUUID(id)) {
      throw new BadRequestException('Invalid property ID format');
    }

    const property = await this.propertyRepo.findOne({
      where: { id },
      relations: [
        'landlord',
        'landlord.user',
        'spaceOverview',
        'area',
        'amenities',
        'rentalConditions',
        'rentalConditions.customFees',
        'rulesPreferences',
        'media',
      ],
    });

    if (!property) {
      throw new NotFoundException(`Property with ID ${id} not found`);
    }

    return property;
  }

  /**
   * Find all properties with filters
   */
  async findAll(
    page: number,
    limit: number,
    filters?: {
      status?: PropertyStatus;
      lga?: string;
      landlordId?: string;
      minPrice?: number;
      maxPrice?: number;
    },
  ) {
    if (page < 1) page = 1;
    if (limit < 1 || limit > 100) limit = 50;

    const queryBuilder = this.propertyRepo
      .createQueryBuilder('property')
      .leftJoinAndSelect('property.landlord', 'landlord')
      .leftJoinAndSelect('property.media', 'media')
      .leftJoinAndSelect('property.spaceOverview', 'spaceOverview')
      .leftJoinAndSelect('property.area', 'area')
      .leftJoinAndSelect('property.amenities', 'amenities')
      .leftJoinAndSelect('property.rentalConditions', 'rentalConditions')
      .leftJoinAndSelect(
        'property.rulesPreferences',
        'rulesPreferences',
      )
      .leftJoinAndSelect('landlord.user', 'user');


    if (filters?.status) {
      queryBuilder.andWhere('property.status = :status', {
        status: filters.status,
      });
    }
    if (filters?.lga) {
      queryBuilder.andWhere('property.lga = :lga', { lga: filters.lga });
    }
    if (filters?.landlordId) {
      if (!this.isValidUUID(filters.landlordId)) {
        throw new BadRequestException('Invalid landlord ID format');
      }
      queryBuilder.andWhere('property.landlordId = :landlordId', {
        landlordId: filters.landlordId,
      });
    }
    if (filters?.minPrice) {
      queryBuilder.andWhere('property.price >= :minPrice', {
        minPrice: filters.minPrice,
      });
    }
    if (filters?.maxPrice) {
      queryBuilder.andWhere('property.price <= :maxPrice', {
        maxPrice: filters.maxPrice,
      });
    }

    const [properties, total] = await queryBuilder
      .skip((page - 1) * limit)
      .take(limit)
      .orderBy('property.createdAt', 'DESC')
      .getManyAndCount();

    return PagedResponseDto.of(properties, total, page, limit);
  }

  /**
   * Find properties by landlord ID
   */
  async findByLandlord(landlordId: string, page: number, limit: number) {
    return this.findAll(page, limit, { landlordId });
  }

  /**
   * Update property
   */
  async update(id: string, dto: UpdatePropertyDto) {
    const property = await this.findById(id);
    Object.assign(property, dto);
    return this.propertyRepo.save(property);
  }

  /**
   * Publish property
   */
  async publish(id: string) {
    const property = await this.findById(id);

    // Check if all required sections are complete
    const isComplete = this.isPropertyComplete(property);
    if (!isComplete) {
      throw new BadRequestException(
        'Cannot publish property. Please complete all required sections: Space Overview, Area, Amenities, Rental Conditions, Rules, and Media.',
      );
    }

    property.status = PropertyStatus.PUBLISHED;
    return this.propertyRepo.save(property);
  }

  /**
   * Archive property
   */
  async archive(id: string) {
    const property = await this.findById(id);
    property.status = PropertyStatus.INACTIVE;
    return this.propertyRepo.save(property);
  }

  /**
   * Delete property
   */
  async delete(id: string) {
    const property = await this.findById(id);
    await this.propertyRepo.remove(property);
    return { message: 'Property deleted successfully' };
  }

  /**
   * Check if property is complete enough to publish
   */
  private isPropertyComplete(property: Property): boolean {
    // Check if all required relations exist
    return !!(
      property.spaceOverview &&
      property.area &&
      property.amenities &&
      property.rentalConditions &&
      property.rulesPreferences &&
      property.media &&
      property.media.imageUrls?.length > 0
    );
  }

  /**
   * Helper method to validate UUID
   */
  private isValidUUID(uuid: string): boolean {
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    return uuidRegex.test(uuid);
  }
}
