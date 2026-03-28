// modules/properties/rules-preferences/rules-preferences.service.ts
import { Injectable, NotFoundException } from '@nestjs/common';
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

  async create(dto: CreateRulesPreferencesDto) {
    const property = await this.propertyRepo.findOne({
      where: { id: dto.propertyId },
    });
    if (!property) throw new NotFoundException('Property not found');

    const rulesPreferences = this.rulesPreferencesRepo.create({
      ...dto,
      property,
    });

    return this.rulesPreferencesRepo.save(rulesPreferences);
  }

  async findByPropertyId(propertyId: string) {
    return this.rulesPreferencesRepo.findOne({
      where: { propertyId },
    });
  }

  async update(propertyId: string, dto: UpdateRulesPreferencesDto) {
    let rulesPreferences = await this.findByPropertyId(propertyId);
    if (!rulesPreferences) {
      return this.create({ propertyId, ...dto });
    }

    Object.assign(rulesPreferences, dto);
    return this.rulesPreferencesRepo.save(rulesPreferences);
  }

  async delete(propertyId: string) {
    const rulesPreferences = await this.findByPropertyId(propertyId);
    if (rulesPreferences) {
      await this.rulesPreferencesRepo.remove(rulesPreferences);
    }
    return { message: 'Rules preferences deleted successfully' };
  }
}
