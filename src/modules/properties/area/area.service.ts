// import {
//   Injectable,
//   NotFoundException,
//   ConflictException,
//   BadRequestException,
// } from '@nestjs/common';
// import { InjectRepository } from '@nestjs/typeorm';
// import { Repository } from 'typeorm';
// import { Area, AccessType } from '@entities/property/area.entity';
// import { Property } from '@entities/property/property.entity';
// import { CreateAreaDto, UpdateAreaDto } from '@/common/dto/area.dto';
//
// @Injectable()
// export class AreaService {
//   constructor(
//     @InjectRepository(Area)
//     private readonly areaRepo: Repository<Area>,
//     @InjectRepository(Property)
//     private readonly propertyRepo: Repository<Property>,
//   ) {}
//
//   /**
//    * Validate area DTO based on access types
//    */
//   private validateAreaDto(dto: CreateAreaDto | UpdateAreaDto) {
//     // Validate Kitchen
//     if (dto.kitchenType === AccessType.NONE) {
//       if (dto.kitchenSharedNumber !== undefined) {
//         throw new BadRequestException(
//           'kitchenSharedNumber cannot be set when kitchenType is NONE',
//         );
//       }
//       if (dto.kitchenAmenities !== undefined && dto.kitchenAmenities.length > 0) {
//         throw new BadRequestException(
//           'kitchenAmenities cannot be set when kitchenType is NONE',
//         );
//       }
//     } else if (dto.kitchenType === AccessType.PRIVATE) {
//       if (dto.kitchenSharedNumber !== undefined) {
//         throw new BadRequestException(
//           'kitchenSharedNumber cannot be set when kitchenType is PRIVATE',
//         );
//       }
//     } else if (dto.kitchenType === AccessType.SHARED) {
//       if (!dto.kitchenSharedNumber) {
//         throw new BadRequestException(
//           'kitchenSharedNumber is required when kitchenType is SHARED',
//         );
//       }
//     }
//
//     // Validate Toilet
//     if (dto.toiletType === AccessType.NONE) {
//       if (dto.toiletNumber !== undefined) {
//         throw new BadRequestException(
//           'toiletNumber cannot be set when toiletType is NONE',
//         );
//       }
//       if (dto.toiletSharedNumber !== undefined) {
//         throw new BadRequestException(
//           'toiletSharedNumber cannot be set when toiletType is NONE',
//         );
//       }
//     } else if (dto.toiletType === AccessType.PRIVATE) {
//       if (!dto.toiletNumber) {
//         throw new BadRequestException(
//           'toiletNumber is required when toiletType is PRIVATE',
//         );
//       }
//       if (dto.toiletSharedNumber !== undefined) {
//         throw new BadRequestException(
//           'toiletSharedNumber cannot be set when toiletType is PRIVATE',
//         );
//       }
//     } else if (dto.toiletType === AccessType.SHARED) {
//       if (!dto.toiletNumber) {
//         throw new BadRequestException(
//           'toiletNumber is required when toiletType is SHARED',
//         );
//       }
//       if (!dto.toiletSharedNumber) {
//         throw new BadRequestException(
//           'toiletSharedNumber is required when toiletType is SHARED',
//         );
//       }
//     }
//
//     // Validate Bathroom
//     if (dto.bathroomType === AccessType.NONE) {
//       if (dto.bathroomNumber !== undefined) {
//         throw new BadRequestException(
//           'bathroomNumber cannot be set when bathroomType is NONE',
//         );
//       }
//       if (dto.bathroomSharedNumber !== undefined) {
//         throw new BadRequestException(
//           'bathroomSharedNumber cannot be set when bathroomType is NONE',
//         );
//       }
//       if (dto.bathroomAmenities !== undefined && dto.bathroomAmenities.length > 0) {
//         throw new BadRequestException(
//           'bathroomAmenities cannot be set when bathroomType is NONE',
//         );
//       }
//     } else if (dto.bathroomType === AccessType.PRIVATE) {
//       if (!dto.bathroomNumber) {
//         throw new BadRequestException(
//           'bathroomNumber is required when bathroomType is PRIVATE',
//         );
//       }
//       if (dto.bathroomSharedNumber !== undefined) {
//         throw new BadRequestException(
//           'bathroomSharedNumber cannot be set when bathroomType is PRIVATE',
//         );
//       }
//     } else if (dto.bathroomType === AccessType.SHARED) {
//       if (!dto.bathroomNumber) {
//         throw new BadRequestException(
//           'bathroomNumber is required when bathroomType is SHARED',
//         );
//       }
//       if (!dto.bathroomSharedNumber) {
//         throw new BadRequestException(
//           'bathroomSharedNumber is required when bathroomType is SHARED',
//         );
//       }
//     }
//
//     // Validate Living Room
//     if (dto.livingRoomType === AccessType.NONE) {
//       if (dto.livingRoomFurnished !== undefined) {
//         throw new BadRequestException(
//           'livingRoomFurnished cannot be set when livingRoomType is NONE',
//         );
//       }
//       if (dto.livingRoomAmenities !== undefined && dto.livingRoomAmenities.length > 0) {
//         throw new BadRequestException(
//           'livingRoomAmenities cannot be set when livingRoomType is NONE',
//         );
//       }
//     }
//   }
//
//   /**
//    * Create area details for a property
//    */
//   async create(propertyId: string, dto: CreateAreaDto) {
//     // Validate DTO
//     this.validateAreaDto(dto);
//
//     const property = await this.propertyRepo.findOne({
//       where: { id: propertyId },
//     });
//     if (!property) {
//       throw new NotFoundException(`Property with ID ${propertyId} not found`);
//     }
//
//     const existing = await this.findByPropertyId(propertyId);
//     if (existing) {
//       throw new ConflictException(
//         `Area details already exist for property ${propertyId}. Use PUT to update instead.`,
//       );
//     }
//
//     // Set defaults for NONE types
//     const areaData = {
//       ...dto,
//       propertyId,
//       property,
//     };
//
//     const area = this.areaRepo.create(areaData);
//     return this.areaRepo.save(area);
//   }
//
//   /**
//    * Find area details by property ID (returns null if not found)
//    */
//   async findByPropertyId(propertyId: string) {
//     const area = await this.areaRepo.findOne({
//       where: { propertyId },
//       relations: ['property'],
//     });
//
//     return area;
//   }
//
//   /**
//    * Update area details (create if doesn't exist)
//    */
//   async update(propertyId: string, dto: UpdateAreaDto) {
//     // Validate DTO
//     this.validateAreaDto(dto);
//
//     let area = await this.findByPropertyId(propertyId);
//
//     if (!area) {
//       // Create new if doesn't exist
//       const property = await this.propertyRepo.findOne({
//         where: { id: propertyId },
//       });
//       if (!property) {
//         throw new NotFoundException(`Property with ID ${propertyId} not found`);
//       }
//
//       area = this.areaRepo.create({
//         ...dto,
//         propertyId,
//         property,
//       });
//     } else {
//       // Update existing
//       Object.assign(area, dto);
//     }
//
//     return this.areaRepo.save(area);
//   }
//
//   /**
//    * Delete area details
//    */
//   async delete(propertyId: string) {
//     const area = await this.findByPropertyId(propertyId);
//     if (area) {
//       await this.areaRepo.remove(area);
//     }
//     return { message: 'Area details deleted successfully' };
//   }
//
//   /**
//    * Check if area details exist
//    */
//   async exists(propertyId: string): Promise<boolean> {
//     const count = await this.areaRepo.count({
//       where: { propertyId },
//     });
//     return count > 0;
//   }
// }


// modules/properties/area/area.service.ts
import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Area, AccessType, LivingRoomAccessType } from '@entities/property/area.entity';
import { Property } from '@entities/property/property.entity';
import { CreateAreaDto, UpdateAreaDto } from '@/common/dto/area.dto';

@Injectable()
export class AreaService {
  constructor(
    @InjectRepository(Area)
    private readonly areaRepo: Repository<Area>,
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
  ) {}

  /**
   * Validate area DTO based on access types
   */
  private validateAreaDto(dto: CreateAreaDto | UpdateAreaDto) {
    // Validate Kitchen (no NONE option)
    if (dto.kitchenType === AccessType.PRIVATE) {
      if (dto.kitchenSharedNumber !== undefined) {
        throw new BadRequestException(
          'kitchenSharedNumber cannot be set when kitchenType is PRIVATE',
        );
      }
    } else if (dto.kitchenType === AccessType.SHARED) {
      if (!dto.kitchenSharedNumber) {
        throw new BadRequestException(
          'kitchenSharedNumber is required when kitchenType is SHARED',
        );
      }
    }

    // Validate Toilet (no NONE option)
    if (dto.toiletType === AccessType.PRIVATE) {
      if (!dto.toiletNumber) {
        throw new BadRequestException(
          'toiletNumber is required when toiletType is PRIVATE',
        );
      }
      if (dto.toiletSharedNumber !== undefined) {
        throw new BadRequestException(
          'toiletSharedNumber cannot be set when toiletType is PRIVATE',
        );
      }
    } else if (dto.toiletType === AccessType.SHARED) {
      if (!dto.toiletNumber) {
        throw new BadRequestException(
          'toiletNumber is required when toiletType is SHARED',
        );
      }
      if (!dto.toiletSharedNumber) {
        throw new BadRequestException(
          'toiletSharedNumber is required when toiletType is SHARED',
        );
      }
    }

    // Validate Bathroom (no NONE option)
    if (dto.bathroomType === AccessType.PRIVATE) {
      if (!dto.bathroomNumber) {
        throw new BadRequestException(
          'bathroomNumber is required when bathroomType is PRIVATE',
        );
      }
      if (dto.bathroomSharedNumber !== undefined) {
        throw new BadRequestException(
          'bathroomSharedNumber cannot be set when bathroomType is PRIVATE',
        );
      }
    } else if (dto.bathroomType === AccessType.SHARED) {
      if (!dto.bathroomNumber) {
        throw new BadRequestException(
          'bathroomNumber is required when bathroomType is SHARED',
        );
      }
      if (!dto.bathroomSharedNumber) {
        throw new BadRequestException(
          'bathroomSharedNumber is required when bathroomType is SHARED',
        );
      }
    }

    // Validate Living Room (has NONE option)
    if (dto.livingRoomType === LivingRoomAccessType.NONE) {
      if (dto.livingRoomFurnished !== undefined) {
        throw new BadRequestException(
          'livingRoomFurnished cannot be set when livingRoomType is NONE',
        );
      }
      if (dto.livingRoomAmenities !== undefined && dto.livingRoomAmenities.length > 0) {
        throw new BadRequestException(
          'livingRoomAmenities cannot be set when livingRoomType is NONE',
        );
      }
    } else if (dto.livingRoomType === LivingRoomAccessType.PRIVATE) {
      // No additional validation needed for PRIVATE
    } else if (dto.livingRoomType === LivingRoomAccessType.SHARED) {
      // No additional validation needed for SHARED
    }
  }

  /**
   * Create area details for a property
   */
  async create(propertyId: string, dto: CreateAreaDto) {
    // Set defaults if not provided
    const defaultDto = {
      kitchenType: AccessType.PRIVATE,
      toiletType: AccessType.PRIVATE,
      bathroomType: AccessType.PRIVATE,
      livingRoomType: LivingRoomAccessType.NONE,
      ...dto,
    };

    // Validate DTO
    this.validateAreaDto(defaultDto);

    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) {
      throw new NotFoundException(`Property with ID ${propertyId} not found`);
    }

    const existing = await this.findByPropertyId(propertyId);
    if (existing) {
      throw new ConflictException(
        `Area details already exist for property ${propertyId}. Use PUT to update instead.`,
      );
    }

    const areaData = {
      ...defaultDto,
      propertyId,
      property,
    };

    const area = this.areaRepo.create(areaData);
    return this.areaRepo.save(area);
  }

  /**
   * Find area details by property ID (returns null if not found)
   */
  async findByPropertyId(propertyId: string) {
    const area = await this.areaRepo.findOne({
      where: { propertyId },
      relations: ['property'],
    });

    return area;
  }

  /**
   * Update area details (create if doesn't exist)
   */
  async update(propertyId: string, dto: UpdateAreaDto) {
    // Validate DTO
    this.validateAreaDto(dto);

    let area = await this.findByPropertyId(propertyId);

    if (!area) {
      // Create new if doesn't exist with defaults
      const property = await this.propertyRepo.findOne({
        where: { id: propertyId },
      });
      if (!property) {
        throw new NotFoundException(`Property with ID ${propertyId} not found`);
      }

      const defaultDto = {
        kitchenType: AccessType.PRIVATE,
        toiletType: AccessType.PRIVATE,
        bathroomType: AccessType.PRIVATE,
        livingRoomType: LivingRoomAccessType.NONE,
        ...dto,
      };

      area = this.areaRepo.create({
        ...defaultDto,
        propertyId,
        property,
      });
    } else {
      // Update existing
      Object.assign(area, dto);
    }

    return this.areaRepo.save(area);
  }

  /**
   * Delete area details
   */
  async delete(propertyId: string) {
    const area = await this.findByPropertyId(propertyId);
    if (area) {
      await this.areaRepo.remove(area);
    }
    return { message: 'Area details deleted successfully' };
  }

  /**
   * Check if area details exist
   */
  async exists(propertyId: string): Promise<boolean> {
    const count = await this.areaRepo.count({
      where: { propertyId },
    });
    return count > 0;
  }
}