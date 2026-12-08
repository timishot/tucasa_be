// modules/properties/rules-preferences/rules-preferences.service.ts
import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RulesPreferences } from '@entities/property/rules-preferences.entity';
import { Property } from '@entities/property/property.entity';
import {
  CreateRulesPreferencesDto,
  UpdateRulesPreferencesDto,
} from '@/common/dto/rules-preferences.dto';

@Injectable()
export class RulesPreferencesService {
  constructor(
    @InjectRepository(RulesPreferences)
    private readonly rulesPreferencesRepo: Repository<RulesPreferences>,
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
  ) {}

  /**
   * Create rules preferences for a property
   */
  async create(propertyId: string, dto: CreateRulesPreferencesDto) {
    // Check if property exists
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) {
      throw new NotFoundException(`Property with ID ${propertyId} not found`);
    }

    // Check if rules preferences already exist for this property
    const existingPreferences = await this.findByPropertyId(propertyId);
    if (existingPreferences) {
      throw new ConflictException(
        `Rules preferences already exist for property ${propertyId}. Use PUT to update instead.`,
      );
    }

    // Create new rules preferences
    const rulesPreferences = this.rulesPreferencesRepo.create({
      ...dto,
      propertyId,
      property,
    });

    return this.rulesPreferencesRepo.save(rulesPreferences);
  }

  /**
   * Find rules preferences by property ID (returns null if not found)
   */
  async findByPropertyId(propertyId: string) {
    const rulesPreferences = await this.rulesPreferencesRepo.findOne({
      where: { propertyId },
      relations: ['property'],
    });

    // ✅ Return null instead of throwing error
    return rulesPreferences;
  }

  /**
   * Update rules preferences (creates if doesn't exist)
   */
  async update(propertyId: string, dto: UpdateRulesPreferencesDto) {
    let rulesPreferences = await this.findByPropertyId(propertyId);

    if (!rulesPreferences) {
      // Create new if doesn't exist
      const property = await this.propertyRepo.findOne({
        where: { id: propertyId },
      });
      if (!property) {
        throw new NotFoundException(`Property with ID ${propertyId} not found`);
      }

      rulesPreferences = this.rulesPreferencesRepo.create({
        ...dto,
        propertyId,
        property,
      });
    } else {
      // Update existing
      Object.assign(rulesPreferences, dto);
    }

    return this.rulesPreferencesRepo.save(rulesPreferences);
  }

  /**
   * Delete rules preferences
   */
  async delete(propertyId: string) {
    const rulesPreferences = await this.findByPropertyId(propertyId);

    if (!rulesPreferences) {
      throw new NotFoundException(
        `Rules preferences not found for property with ID ${propertyId}`,
      );
    }

    await this.rulesPreferencesRepo.remove(rulesPreferences);
    return {
      message: `Rules preferences for property ${propertyId} deleted successfully`,
    };
  }

  /**
   * Check if rules preferences exist for a property
   */
  async exists(propertyId: string): Promise<boolean> {
    const count = await this.rulesPreferencesRepo.count({
      where: { propertyId },
    });
    return count > 0;
  }
}
