// // modules/properties/amenities/amenities.service.ts
// import {
//   Injectable,
//   NotFoundException,
//   ConflictException,
// } from '@nestjs/common';
// import { InjectRepository } from '@nestjs/typeorm';
// import { Repository } from 'typeorm';
// import { Amenities } from '@entities/property/amenities.entity';
// import { Property } from '@entities/property/property.entity';
// import {
//   CreateAmenitiesDto,
//   UpdateAmenitiesDto,
// } from '@/common/dto/amenities.dto';
//
// @Injectable()
// export class AmenitiesService {
//   constructor(
//     @InjectRepository(Amenities)
//     private readonly amenitiesRepo: Repository<Amenities>,
//     @InjectRepository(Property)
//     private readonly propertyRepo: Repository<Property>,
//   ) {}
//
//   /**
//    * Create amenities for a property
//    */
//   async create(propertyId: string, dto: CreateAmenitiesDto) {
//     // Check if property exists
//     const property = await this.propertyRepo.findOne({
//       where: { id: propertyId },
//     });
//     if (!property) {
//       throw new NotFoundException(`Property with ID ${propertyId} not found`);
//     }
//
//     // Check if amenities already exist for this property
//     const existingAmenities = await this.findByPropertyId(propertyId);
//     if (existingAmenities) {
//       throw new ConflictException(
//         `Amenities already exist for property ${propertyId}. Use PUT to update instead.`,
//       );
//     }
//
//     // Create new amenities
//     const amenities = this.amenitiesRepo.create({
//       ...dto,
//       propertyId,
//       property,
//     });
//
//     return this.amenitiesRepo.save(amenities);
//   }
//
//   /**
//    * Find amenities by property ID (returns null if not found)
//    */
//   async findByPropertyId(propertyId: string) {
//     const amenities = await this.amenitiesRepo.findOne({
//       where: { propertyId },
//       relations: ['property'],
//     });
//
//     // ✅ Return null instead of throwing error
//     return amenities;
//   }
//
//   /**
//    * Update amenities (create if doesn't exist)
//    */
//   async update(propertyId: string, dto: UpdateAmenitiesDto) {
//     let amenities = await this.findByPropertyId(propertyId);
//
//     if (!amenities) {
//       // Create new if doesn't exist
//       const property = await this.propertyRepo.findOne({
//         where: { id: propertyId },
//       });
//       if (!property) {
//         throw new NotFoundException(`Property with ID ${propertyId} not found`);
//       }
//
//       amenities = this.amenitiesRepo.create({
//         ...dto,
//         propertyId,
//         property,
//       });
//     } else {
//       // Update existing
//       Object.assign(amenities, dto);
//     }
//
//     return this.amenitiesRepo.save(amenities);
//   }
//
//   /**
//    * Delete amenities
//    */
//   async delete(propertyId: string) {
//     const amenities = await this.findByPropertyId(propertyId);
//
//     if (!amenities) {
//       throw new NotFoundException(
//         `Amenities not found for property with ID ${propertyId}`,
//       );
//     }
//
//     await this.amenitiesRepo.remove(amenities);
//     return {
//       message: `Amenities for property ${propertyId} deleted successfully`,
//     };
//   }
//
//   /**
//    * Check if amenities exist for a property
//    */
//   async exists(propertyId: string): Promise<boolean> {
//     const count = await this.amenitiesRepo.count({
//       where: { propertyId },
//     });
//     return count > 0;
//   }
// }

// modules/properties/amenities/amenities.service.ts
import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Amenities } from '@entities/property/amenities.entity';
import { Property } from '@entities/property/property.entity';
import {
  CreateAmenitiesDto,
  UpdateAmenitiesDto,
} from '@/common/dto/amenities.dto';

@Injectable()
export class AmenitiesService {
  constructor(
    @InjectRepository(Amenities)
    private readonly amenitiesRepo: Repository<Amenities>,
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
  ) {}

  /**
   * Validate amenities DTO for conditional fields
   */
  private validateAmenitiesDto(dto: CreateAmenitiesDto | UpdateAmenitiesDto) {
    // Validate WiFi
    if (dto.hasWifi === false && dto.wifiSpeed) {
      throw new BadRequestException(
        'wifiSpeed cannot be set when hasWifi is false',
      );
    }

    // Validate Electricity
    if (dto.hasElectricity === false && dto.backupPower) {
      throw new BadRequestException(
        'backupPower cannot be set when hasElectricity is false',
      );
    }

    // Validate Water
    if (dto.hasWater === false && dto.waterSource) {
      throw new BadRequestException(
        'waterSource cannot be set when hasWater is false',
      );
    }

    // Validate Air Conditioning
    if (dto.hasAirConditioning === false && dto.acType) {
      throw new BadRequestException(
        'acType cannot be set when hasAirConditioning is false',
      );
    }

    // Validate Washing Machine
    if (dto.hasWashingMachine === false && dto.washingMachineType) {
      throw new BadRequestException(
        'washingMachineType cannot be set when hasWashingMachine is false',
      );
    }
  }

  /**
   * Create amenities for a property
   */
  async create(propertyId: string, dto: CreateAmenitiesDto) {
    // Validate DTO
    this.validateAmenitiesDto(dto);

    // Check if property exists
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) {
      throw new NotFoundException(`Property with ID ${propertyId} not found`);
    }

    // Check if amenities already exist for this property
    const existingAmenities = await this.findByPropertyId(propertyId);
    if (existingAmenities) {
      throw new ConflictException(
        `Amenities already exist for property ${propertyId}. Use PUT to update instead.`,
      );
    }

    // Create new amenities
    const amenities = this.amenitiesRepo.create({
      ...dto,
      propertyId,
      property,
    });

    return this.amenitiesRepo.save(amenities);
  }

  /**
   * Find amenities by property ID (returns null if not found)
   */
  async findByPropertyId(propertyId: string) {
    const amenities = await this.amenitiesRepo.findOne({
      where: { propertyId },
      relations: ['property'],
    });

    return amenities;
  }

  /**
   * Update amenities (create if doesn't exist)
   */
  async update(propertyId: string, dto: UpdateAmenitiesDto) {
    // Validate DTO
    this.validateAmenitiesDto(dto);

    let amenities = await this.findByPropertyId(propertyId);

    if (!amenities) {
      // Create new if doesn't exist
      const property = await this.propertyRepo.findOne({
        where: { id: propertyId },
      });
      if (!property) {
        throw new NotFoundException(`Property with ID ${propertyId} not found`);
      }

      amenities = this.amenitiesRepo.create({
        ...dto,
        propertyId,
        property,
      });
    } else {
      // Update existing
      Object.assign(amenities, dto);
    }

    return this.amenitiesRepo.save(amenities);
  }

  /**
   * Delete amenities
   */
  async delete(propertyId: string) {
    const amenities = await this.findByPropertyId(propertyId);

    if (!amenities) {
      throw new NotFoundException(
        `Amenities not found for property with ID ${propertyId}`,
      );
    }

    await this.amenitiesRepo.remove(amenities);
    return {
      message: `Amenities for property ${propertyId} deleted successfully`,
    };
  }

  /**
   * Check if amenities exist for a property
   */
  async exists(propertyId: string): Promise<boolean> {
    const count = await this.amenitiesRepo.count({
      where: { propertyId },
    });
    return count > 0;
  }

  /**
   * Get amenities summary (counts of features)
   */
  async getSummary(propertyId: string) {
    const amenities = await this.findByPropertyId(propertyId);

    if (!amenities) {
      return null;
    }

    return {
      utilities: {
        hasWifi: amenities.hasWifi,
        hasElectricity: amenities.hasElectricity,
        hasWater: amenities.hasWater,
      },
      climateControl: {
        hasAirConditioning: amenities.hasAirConditioning,
        fans: amenities.fans?.length || 0,
      },
      laundry: {
        hasWashingMachine: amenities.hasWashingMachine,
        washingMachineType: amenities.washingMachineType,
        otherLaundry: amenities.otherLaundry?.length || 0,
      },
      recreation: amenities.recreation?.length || 0,
      security: amenities.security?.length || 0,
      accessibility: amenities.accessibility?.length || 0,
    };
  }
}