// modules/properties/custom-fees/custom-fees.service.ts
import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CustomFee } from '@entities/property/custom-fee.entity';
import { RentalConditions } from '@entities/property/rental-conditions.entity';
import {
  CreateCustomFeeDto,
  UpdateCustomFeeDto,
  MOST_FEES,
  TOO_MANY_FEES,
} from '@/common/dto/custom-fee.dto';

@Injectable()
export class CustomFeesService {
  constructor(
    @InjectRepository(CustomFee)
    private readonly customFeeRepo: Repository<CustomFee>,
    @InjectRepository(RentalConditions)
    private readonly rentalConditionsRepo: Repository<RentalConditions>,
  ) {}

  /**
   * Create a custom fee for a rental condition
   */
  async create(rentalConditionId: string, dto: CreateCustomFeeDto) {
    // Check if rental conditions exist
    const rentalConditions = await this.rentalConditionsRepo.findOne({
      where: { id: rentalConditionId },
    });

    if (!rentalConditions) {
      throw new NotFoundException(
        `Rental conditions with ID ${rentalConditionId} not found`,
      );
    }

    // Check if custom fee with same name already exists
    const existingFee = await this.customFeeRepo.findOne({
      where: {
        rentalConditionId,
        name: dto.name,
      },
    });

    if (existingFee) {
      throw new ConflictException(
        `Custom fee with name "${dto.name}" already exists for this rental condition`,
      );
    }

    if ((await this.customFeeRepo.count({ where: { rentalConditionId } })) >= MOST_FEES) throw new ConflictException(TOO_MANY_FEES);

    // Create new custom fee
    const customFee = this.customFeeRepo.create({
      ...dto,
      rentalConditions,
      rentalConditionId,
    });

    const saved = await this.customFeeRepo.save(customFee);

    // Return with relations
    return this.findById(saved.id);
  }

  /**
   * Find all custom fees for a rental condition (returns empty array if none)
   */
  async findByRentalConditionId(rentalConditionId: string) {
    // Check if rental conditions exist
    const rentalConditions = await this.rentalConditionsRepo.findOne({
      where: { id: rentalConditionId },
    });

    if (!rentalConditions) {
      throw new NotFoundException(
        `Rental conditions with ID ${rentalConditionId} not found`,
      );
    }

    const customFees = await this.customFeeRepo.find({
      where: { rentalConditionId },
      order: { createdAt: 'DESC' },
    });

    // ✅ Return empty array instead of throwing error
    return customFees;
  }

  /** One fee of these rental conditions: a link that mixes two homes finds nothing. */
  async findIn(rentalConditionId: string, id: string) {
    const fee = await this.findById(id);
    if (fee.rentalConditionId !== rentalConditionId) throw new NotFoundException(`Custom fee with ID ${id} not found`);
    return fee;
  }

  /**
   * Find a custom fee by ID
   */
  async findById(id: string) {
    const customFee = await this.customFeeRepo.findOne({
      where: { id },
      relations: ['rentalConditions'],
    });

    if (!customFee) {
      throw new NotFoundException(`Custom fee with ID ${id} not found`);
    }

    return customFee;
  }

  /**
   * Update a custom fee
   */
  async update(id: string, dto: UpdateCustomFeeDto) {
    const customFee = await this.findById(id);

    // If updating name, check for duplicates
    if (dto.name && dto.name !== customFee.name) {
      const existingFee = await this.customFeeRepo.findOne({
        where: {
          rentalConditionId: customFee.rentalConditionId,
          name: dto.name,
        },
      });

      if (existingFee) {
        throw new ConflictException(
          `Custom fee with name "${dto.name}" already exists for this rental condition`,
        );
      }
    }

    Object.assign(customFee, dto);
    const updated = await this.customFeeRepo.save(customFee);

    return this.findById(updated.id);
  }

  /**
   * Delete a custom fee
   */
  async delete(id: string) {
    const customFee = await this.findById(id);
    await this.customFeeRepo.remove(customFee);
    return {
      message: `Custom fee "${customFee.name}" deleted successfully`,
      deletedId: id,
    };
  }

  /**
   * Delete all custom fees for a rental condition (silently succeeds if none)
   */
  async deleteByRentalConditionId(rentalConditionId: string) {
    const customFees = await this.customFeeRepo.find({
      where: { rentalConditionId },
    });

    if (customFees.length === 0) {
      // ✅ Return success even if no fees to delete
      return {
        message: 'No custom fees to delete',
        deletedCount: 0,
        rentalConditionId,
      };
    }

    const deletedCount = customFees.length;
    await this.customFeeRepo.remove(customFees);

    return {
      message: `${deletedCount} custom fee(s) deleted successfully`,
      deletedCount,
      rentalConditionId,
    };
  }

  /**
   * Get total amount of all custom fees for a rental condition
   */
  async getTotalAmount(rentalConditionId: string): Promise<number> {
    const customFees = await this.findByRentalConditionId(rentalConditionId);
    return customFees.reduce((total, fee) => total + (fee.amount || 0), 0);
  }

  /**
   * Get custom fees grouped by type
   */
  async getGroupedByType(rentalConditionId: string) {
    const customFees = await this.findByRentalConditionId(rentalConditionId);

    if (customFees.length === 0) {
      return {};
    }

    const grouped = customFees.reduce(
      (acc, fee) => {
        const type = fee.type || 'other';
        if (!acc[type]) {
          acc[type] = [];
        }
        acc[type].push(fee);
        return acc;
      },
      {} as Record<string, CustomFee[]>,
    );

    return grouped;
  }

  /**
   * Check if a custom fee exists
   */
  async exists(id: string): Promise<boolean> {
    const count = await this.customFeeRepo.count({ where: { id } });
    return count > 0;
  }

  /**
   * Check if a custom fee with given name exists for a rental condition
   */
  async existsByName(
    rentalConditionId: string,
    name: string,
  ): Promise<boolean> {
    const count = await this.customFeeRepo.count({
      where: { rentalConditionId, name },
    });
    return count > 0;
  }
}
