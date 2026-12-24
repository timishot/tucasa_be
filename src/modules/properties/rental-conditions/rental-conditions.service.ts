// // // // modules/properties/rental-conditions/rental-conditions.service.ts
// // // import {
// // //   Injectable,
// // //   NotFoundException,
// // //   ConflictException,
// // // } from '@nestjs/common';
// // // import { InjectRepository } from '@nestjs/typeorm';
// // // import { Repository } from 'typeorm';
// // // import { CustomFeesService } from '../custom-fees/custom-fees.service';
// // // import { RentalConditions } from '@entities/property/rental-conditions.entity';
// // // import { Property } from '@entities/property/property.entity';
// // // import { CustomFee } from '@entities/property/custom-fee.entity';
// // // import {
// // //   CreateRentalConditionsDto,
// // //   UpdateRentalConditionsDto,
// // // } from '@/common/dto/rental-conditions.dto';
// // //
// // // @Injectable()
// // // export class RentalConditionsService {
// // //   constructor(
// // //     @InjectRepository(RentalConditions)
// // //     private readonly rentalConditionsRepo: Repository<RentalConditions>,
// // //     @InjectRepository(Property)
// // //     private readonly propertyRepo: Repository<Property>,
// // //     @InjectRepository(CustomFee)
// // //     private readonly customFeeRepo: Repository<CustomFee>,
// // //     private readonly customFeesService: CustomFeesService,
// // //   ) {}
// // //
// // //   /**
// // //    * Create rental conditions for a property
// // //    */
// // //   async create(propertyId: string, dto: CreateRentalConditionsDto) {
// // //     // Check if property exists
// // //     const property = await this.propertyRepo.findOne({
// // //       where: { id: propertyId },
// // //     });
// // //     if (!property) {
// // //       throw new NotFoundException(`Property with ID ${propertyId} not found`);
// // //     }
// // //
// // //     // Check if rental conditions already exist for this property
// // //     const existingConditions = await this.findByPropertyId(propertyId);
// // //     if (existingConditions) {
// // //       throw new ConflictException(
// // //         `Rental conditions already exist for property ${propertyId}. Use PUT to update instead.`,
// // //       );
// // //     }
// // //
// // //     // Create new rental conditions
// // //     const rentalConditions = this.rentalConditionsRepo.create({
// // //       ...dto,
// // //       propertyId,
// // //       property,
// // //     });
// // //
// // //     const saved = await this.rentalConditionsRepo.save(rentalConditions);
// // //
// // //     // Create custom fees if any
// // //     if (dto.customFees?.length) {
// // //       for (const fee of dto.customFees) {
// // //         await this.customFeesService.create(saved.id, fee);
// // //       }
// // //     }
// // //
// // //     // Return with custom fees
// // //     return this.findByPropertyId(propertyId);
// // //   }
// // //
// // //   /**
// // //    * Find rental conditions by property ID (returns null if not found)
// // //    */
// // //   async findByPropertyId(propertyId: string) {
// // //     const rentalConditions = await this.rentalConditionsRepo.findOne({
// // //       where: { propertyId },
// // //       relations: ['customFees'],
// // //     });
// // //
// // //     // ✅ Return null instead of throwing error
// // //     return rentalConditions;
// // //   }
// // //
// // //   /**
// // //    * Update rental conditions (create if doesn't exist)
// // //    */
// // //   async update(propertyId: string, dto: UpdateRentalConditionsDto) {
// // //     let rentalConditions = await this.findByPropertyId(propertyId);
// // //
// // //     if (!rentalConditions) {
// // //       // Create new if doesn't exist
// // //       const property = await this.propertyRepo.findOne({
// // //         where: { id: propertyId },
// // //       });
// // //       if (!property) {
// // //         throw new NotFoundException(`Property with ID ${propertyId} not found`);
// // //       }
// // //
// // //       rentalConditions = this.rentalConditionsRepo.create({
// // //         ...dto,
// // //         propertyId,
// // //         property,
// // //       });
// // //     } else {
// // //       // Update existing
// // //       Object.assign(rentalConditions, dto);
// // //     }
// // //
// // //     const saved = await this.rentalConditionsRepo.save(rentalConditions);
// // //
// // //     // Return with custom fees
// // //     return this.findByPropertyId(propertyId);
// // //   }
// // //
// // //   /**
// // //    * Upsert method (create or update) - for backward compatibility
// // //    */
// // //   async upsert(propertyId: string, dto: UpdateRentalConditionsDto) {
// // //     return this.update(propertyId, dto);
// // //   }
// // //
// // //   /**
// // //    * Delete rental conditions
// // //    */
// // //   async delete(propertyId: string) {
// // //     const rentalConditions = await this.findByPropertyId(propertyId);
// // //
// // //     if (!rentalConditions) {
// // //       throw new NotFoundException(
// // //         `Rental conditions not found for property with ID ${propertyId}`,
// // //       );
// // //     }
// // //
// // //     // Delete associated custom fees first
// // //     try {
// // //       await this.customFeesService.deleteByRentalConditionId(
// // //         rentalConditions.id,
// // //       );
// // //     } catch (error) {
// // //       // If no custom fees, continue
// // //       if (error instanceof NotFoundException) {
// // //         // No custom fees to delete, continue
// // //       } else {
// // //         throw error;
// // //       }
// // //     }
// // //
// // //     // Delete rental conditions
// // //     await this.rentalConditionsRepo.remove(rentalConditions);
// // //
// // //     return {
// // //       message: `Rental conditions for property ${propertyId} deleted successfully`,
// // //     };
// // //   }
// // //
// // //   /**
// // //    * Check if rental conditions exist for a property
// // //    */
// // //   async exists(propertyId: string): Promise<boolean> {
// // //     const count = await this.rentalConditionsRepo.count({
// // //       where: { propertyId },
// // //     });
// // //     return count > 0;
// // //   }
// // // }
// //
// // // modules/properties/rental-conditions/rental-conditions.service.ts
// // import {
// //   Injectable,
// //   NotFoundException,
// //   ConflictException,
// //   BadRequestException,
// // } from '@nestjs/common';
// // import { InjectRepository } from '@nestjs/typeorm';
// // import { Repository } from 'typeorm';
// // import { CustomFeesService } from '../custom-fees/custom-fees.service';
// // import { RentalConditions, FeeType } from '@entities/property/rental-conditions.entity';
// // import { Property } from '@entities/property/property.entity';
// // import { CustomFee } from '@entities/property/custom-fee.entity';
// // import {
// //   CreateRentalConditionsDto,
// //   UpdateRentalConditionsDto,
// // } from '@/common/dto/rental-conditions.dto';
// //
// // @Injectable()
// // export class RentalConditionsService {
// //   constructor(
// //     @InjectRepository(RentalConditions)
// //     private readonly rentalConditionsRepo: Repository<RentalConditions>,
// //     @InjectRepository(Property)
// //     private readonly propertyRepo: Repository<Property>,
// //     @InjectRepository(CustomFee)
// //     private readonly customFeeRepo: Repository<CustomFee>,
// //     private readonly customFeesService: CustomFeesService,
// //   ) {}
// //
// //   /**
// //    * Validate rental conditions DTO based on conditional fields
// //    */
// //   private validateRentalConditionsDto(dto: CreateRentalConditionsDto | UpdateRentalConditionsDto) {
// //     // Validate Miscellaneous Fee
// //     if (dto.hasMiscellaneousFee === false) {
// //       if (dto.miscellaneousType !== undefined) {
// //         throw new BadRequestException(
// //           'miscellaneousType cannot be set when hasMiscellaneousFee is false',
// //         );
// //       }
// //       if (dto.miscellaneousDescription !== undefined) {
// //         throw new BadRequestException(
// //           'miscellaneousDescription cannot be set when hasMiscellaneousFee is false',
// //         );
// //       }
// //       if (dto.miscellaneousFrequency !== undefined) {
// //         throw new BadRequestException(
// //           'miscellaneousFrequency cannot be set when hasMiscellaneousFee is false',
// //         );
// //       }
// //       if (dto.miscellaneousFee !== undefined) {
// //         throw new BadRequestException(
// //           'miscellaneousFee cannot be set when hasMiscellaneousFee is false',
// //         );
// //       }
// //     }
// //
// //     // Validate Damage Fee
// //     if (dto.hasDamageFee === false) {
// //       if (dto.damageType !== undefined) {
// //         throw new BadRequestException(
// //           'damageType cannot be set when hasDamageFee is false',
// //         );
// //       }
// //       if (dto.damageFee !== undefined) {
// //         throw new BadRequestException(
// //           'damageFee cannot be set when hasDamageFee is false',
// //         );
// //       }
// //       if (dto.damageRefundable !== undefined) {
// //         throw new BadRequestException(
// //           'damageRefundable cannot be set when hasDamageFee is false',
// //         );
// //       }
// //       if (dto.damageDescription !== undefined) {
// //         throw new BadRequestException(
// //           'damageDescription cannot be set when hasDamageFee is false',
// //         );
// //       }
// //     }
// //
// //     // Validate Electricity
// //     if (dto.electricityType === FeeType.INCLUDED) {
// //       if (dto.electricityFrequency !== undefined) {
// //         throw new BadRequestException(
// //           'electricityFrequency cannot be set when electricityType is INCLUDED',
// //         );
// //       }
// //       if (dto.electricityCalculation !== undefined) {
// //         throw new BadRequestException(
// //           'electricityCalculation cannot be set when electricityType is INCLUDED',
// //         );
// //       }
// //       if (dto.electricityFee !== undefined) {
// //         throw new BadRequestException(
// //           'electricityFee cannot be set when electricityType is INCLUDED',
// //         );
// //       }
// //     }
// //
// //     // Validate Water
// //     if (dto.waterType === FeeType.INCLUDED) {
// //       if (dto.waterFrequency !== undefined) {
// //         throw new BadRequestException(
// //           'waterFrequency cannot be set when waterType is INCLUDED',
// //         );
// //       }
// //       if (dto.waterCalculation !== undefined) {
// //         throw new BadRequestException(
// //           'waterCalculation cannot be set when waterType is INCLUDED',
// //         );
// //       }
// //       if (dto.waterFee !== undefined) {
// //         throw new BadRequestException(
// //           'waterFee cannot be set when waterType is INCLUDED',
// //         );
// //       }
// //     }
// //
// //     // Validate Waste Disposal
// //     if (dto.wasteDisposalType === FeeType.INCLUDED) {
// //       if (dto.wasteDisposalFrequency !== undefined) {
// //         throw new BadRequestException(
// //           'wasteDisposalFrequency cannot be set when wasteDisposalType is INCLUDED',
// //         );
// //       }
// //       if (dto.wasteDisposalCalculation !== undefined) {
// //         throw new BadRequestException(
// //           'wasteDisposalCalculation cannot be set when wasteDisposalType is INCLUDED',
// //         );
// //       }
// //       if (dto.wasteDisposalFee !== undefined) {
// //         throw new BadRequestException(
// //           'wasteDisposalFee cannot be set when wasteDisposalType is INCLUDED',
// //         );
// //       }
// //     }
// //
// //     // Validate Internet
// //     if (dto.internetType === FeeType.INCLUDED) {
// //       if (dto.internetFrequency !== undefined) {
// //         throw new BadRequestException(
// //           'internetFrequency cannot be set when internetType is INCLUDED',
// //         );
// //       }
// //       if (dto.internetCalculation !== undefined) {
// //         throw new BadRequestException(
// //           'internetCalculation cannot be set when internetType is INCLUDED',
// //         );
// //       }
// //       if (dto.internetFee !== undefined) {
// //         throw new BadRequestException(
// //           'internetFee cannot be set when internetType is INCLUDED',
// //         );
// //       }
// //     }
// //   }
// //
// //   /**
// //    * Create rental conditions for a property
// //    */
// //   async create(propertyId: string, dto: CreateRentalConditionsDto) {
// //     // Validate DTO
// //     this.validateRentalConditionsDto(dto);
// //
// //     // Check if property exists
// //     const property = await this.propertyRepo.findOne({
// //       where: { id: propertyId },
// //     });
// //     if (!property) {
// //       throw new NotFoundException(`Property with ID ${propertyId} not found`);
// //     }
// //
// //     // Check if rental conditions already exist for this property
// //     const existingConditions = await this.findByPropertyId(propertyId);
// //     if (existingConditions) {
// //       throw new ConflictException(
// //         `Rental conditions already exist for property ${propertyId}. Use PUT to update instead.`,
// //       );
// //     }
// //
// //     // Create new rental conditions
// //     const rentalConditions = this.rentalConditionsRepo.create({
// //       ...dto,
// //       propertyId,
// //       property,
// //     });
// //
// //     const saved = await this.rentalConditionsRepo.save(rentalConditions);
// //
// //     // Create custom fees if any
// //     if (dto.customFees?.length) {
// //       for (const fee of dto.customFees) {
// //         await this.customFeesService.create(saved.id, fee);
// //       }
// //     }
// //
// //     // Return with custom fees
// //     return this.findByPropertyId(propertyId);
// //   }
// //
// //   /**
// //    * Find rental conditions by property ID (returns null if not found)
// //    */
// //   async findByPropertyId(propertyId: string) {
// //     const rentalConditions = await this.rentalConditionsRepo.findOne({
// //       where: { propertyId },
// //       relations: ['customFees'],
// //     });
// //
// //     return rentalConditions;
// //   }
// //
// //   /**
// //    * Update rental conditions (create if doesn't exist)
// //    */
// //   async update(propertyId: string, dto: UpdateRentalConditionsDto) {
// //     // Validate DTO
// //     this.validateRentalConditionsDto(dto);
// //
// //     let rentalConditions = await this.findByPropertyId(propertyId);
// //
// //     if (!rentalConditions) {
// //       // Create new if doesn't exist
// //       const property = await this.propertyRepo.findOne({
// //         where: { id: propertyId },
// //       });
// //       if (!property) {
// //         throw new NotFoundException(`Property with ID ${propertyId} not found`);
// //       }
// //
// //       rentalConditions = this.rentalConditionsRepo.create({
// //         ...dto,
// //         propertyId,
// //         property,
// //       });
// //     } else {
// //       // Update existing
// //       Object.assign(rentalConditions, dto);
// //     }
// //
// //     const saved = await this.rentalConditionsRepo.save(rentalConditions);
// //
// //     // Return with custom fees
// //     return this.findByPropertyId(propertyId);
// //   }
// //
// //   /**
// //    * Upsert method (create or update) - for backward compatibility
// //    */
// //   async upsert(propertyId: string, dto: UpdateRentalConditionsDto) {
// //     return this.update(propertyId, dto);
// //   }
// //
// //   /**
// //    * Delete rental conditions
// //    */
// //   async delete(propertyId: string) {
// //     const rentalConditions = await this.findByPropertyId(propertyId);
// //
// //     if (!rentalConditions) {
// //       throw new NotFoundException(
// //         `Rental conditions not found for property with ID ${propertyId}`,
// //       );
// //     }
// //
// //     // Delete associated custom fees first
// //     try {
// //       await this.customFeesService.deleteByRentalConditionId(
// //         rentalConditions.id,
// //       );
// //     } catch (error) {
// //       // If no custom fees, continue
// //       if (error instanceof NotFoundException) {
// //         // No custom fees to delete, continue
// //       } else {
// //         throw error;
// //       }
// //     }
// //
// //     // Delete rental conditions
// //     await this.rentalConditionsRepo.remove(rentalConditions);
// //
// //     return {
// //       message: `Rental conditions for property ${propertyId} deleted successfully`,
// //     };
// //   }
// //
// //   /**
// //    * Check if rental conditions exist for a property
// //    */
// //   async exists(propertyId: string): Promise<boolean> {
// //     const count = await this.rentalConditionsRepo.count({
// //       where: { propertyId },
// //     });
// //     return count > 0;
// //   }
// //
// //
// // }
//
// // modules/properties/rental-conditions/rental-conditions.service.ts
// import {
//   Injectable,
//   NotFoundException,
//   ConflictException,
//   BadRequestException,
// } from '@nestjs/common';
// import { InjectRepository } from '@nestjs/typeorm';
// import { Repository } from 'typeorm';
// import { CustomFeesService } from '../custom-fees/custom-fees.service';
// import { RentalConditions, FeeType } from '@entities/property/rental-conditions.entity';
// import { Property } from '@entities/property/property.entity';
// import { CustomFee } from '@entities/property/custom-fee.entity';
// import {
//   CreateRentalConditionsDto,
//   UpdateRentalConditionsDto,
// } from '@/common/dto/rental-conditions.dto';
//
// @Injectable()
// export class RentalConditionsService {
//   constructor(
//     @InjectRepository(RentalConditions)
//     private readonly rentalConditionsRepo: Repository<RentalConditions>,
//     @InjectRepository(Property)
//     private readonly propertyRepo: Repository<Property>,
//     @InjectRepository(CustomFee)
//     private readonly customFeeRepo: Repository<CustomFee>,
//     private readonly customFeesService: CustomFeesService,
//   ) {}
//
//   /**
//    * Validate rental conditions DTO based on conditional fields
//    */
//   private validateRentalConditionsDto(dto: CreateRentalConditionsDto | UpdateRentalConditionsDto) {
//     // Validate Miscellaneous Fee
//     if (dto.hasMiscellaneousFee === false) {
//       if (dto.miscellaneousType !== undefined) {
//         throw new BadRequestException(
//           'miscellaneousType cannot be set when hasMiscellaneousFee is false',
//         );
//       }
//       if (dto.miscellaneousDescription !== undefined) {
//         throw new BadRequestException(
//           'miscellaneousDescription cannot be set when hasMiscellaneousFee is false',
//         );
//       }
//       if (dto.miscellaneousFrequency !== undefined) {
//         throw new BadRequestException(
//           'miscellaneousFrequency cannot be set when hasMiscellaneousFee is false',
//         );
//       }
//       if (dto.miscellaneousFee !== undefined) {
//         throw new BadRequestException(
//           'miscellaneousFee cannot be set when hasMiscellaneousFee is false',
//         );
//       }
//     }
//
//     // Validate Damage Fee
//     if (dto.hasDamageFee === false) {
//       if (dto.damageType !== undefined) {
//         throw new BadRequestException(
//           'damageType cannot be set when hasDamageFee is false',
//         );
//       }
//       if (dto.damageFee !== undefined) {
//         throw new BadRequestException(
//           'damageFee cannot be set when hasDamageFee is false',
//         );
//       }
//       if (dto.damageRefundable !== undefined) {
//         throw new BadRequestException(
//           'damageRefundable cannot be set when hasDamageFee is false',
//         );
//       }
//       if (dto.damageDescription !== undefined) {
//         throw new BadRequestException(
//           'damageDescription cannot be set when hasDamageFee is false',
//         );
//       }
//     }
//
//     // Validate Electricity
//     if (dto.electricityType === FeeType.INCLUDED) {
//       if (dto.electricityFrequency !== undefined) {
//         throw new BadRequestException(
//           'electricityFrequency cannot be set when electricityType is INCLUDED',
//         );
//       }
//       if (dto.electricityCalculation !== undefined) {
//         throw new BadRequestException(
//           'electricityCalculation cannot be set when electricityType is INCLUDED',
//         );
//       }
//       if (dto.electricityFee !== undefined) {
//         throw new BadRequestException(
//           'electricityFee cannot be set when electricityType is INCLUDED',
//         );
//       }
//     }
//
//     // Validate Water
//     if (dto.waterType === FeeType.INCLUDED) {
//       if (dto.waterFrequency !== undefined) {
//         throw new BadRequestException(
//           'waterFrequency cannot be set when waterType is INCLUDED',
//         );
//       }
//       if (dto.waterCalculation !== undefined) {
//         throw new BadRequestException(
//           'waterCalculation cannot be set when waterType is INCLUDED',
//         );
//       }
//       if (dto.waterFee !== undefined) {
//         throw new BadRequestException(
//           'waterFee cannot be set when waterType is INCLUDED',
//         );
//       }
//     }
//
//     // Validate Waste Disposal
//     if (dto.wasteDisposalType === FeeType.INCLUDED) {
//       if (dto.wasteDisposalFrequency !== undefined) {
//         throw new BadRequestException(
//           'wasteDisposalFrequency cannot be set when wasteDisposalType is INCLUDED',
//         );
//       }
//       if (dto.wasteDisposalCalculation !== undefined) {
//         throw new BadRequestException(
//           'wasteDisposalCalculation cannot be set when wasteDisposalType is INCLUDED',
//         );
//       }
//       if (dto.wasteDisposalFee !== undefined) {
//         throw new BadRequestException(
//           'wasteDisposalFee cannot be set when wasteDisposalType is INCLUDED',
//         );
//       }
//     }
//
//     // Validate Internet
//     if (dto.internetType === FeeType.INCLUDED) {
//       if (dto.internetFrequency !== undefined) {
//         throw new BadRequestException(
//           'internetFrequency cannot be set when internetType is INCLUDED',
//         );
//       }
//       if (dto.internetCalculation !== undefined) {
//         throw new BadRequestException(
//           'internetCalculation cannot be set when internetType is INCLUDED',
//         );
//       }
//       if (dto.internetFee !== undefined) {
//         throw new BadRequestException(
//           'internetFee cannot be set when internetType is INCLUDED',
//         );
//       }
//     }
//   }
//
//   /**
//    * Create rental conditions for a property
//    */
//   async create(propertyId: string, dto: CreateRentalConditionsDto) {
//     // Validate DTO
//     this.validateRentalConditionsDto(dto);
//
//     // Check if property exists
//     const property = await this.propertyRepo.findOne({
//       where: { id: propertyId },
//     });
//     if (!property) {
//       throw new NotFoundException(`Property with ID ${propertyId} not found`);
//     }
//
//     // Check if rental conditions already exist for this property
//     const existingConditions = await this.findByPropertyId(propertyId);
//     if (existingConditions) {
//       throw new ConflictException(
//         `Rental conditions already exist for property ${propertyId}. Use PUT to update instead.`,
//       );
//     }
//
//     // Create new rental conditions
//     const rentalConditions = this.rentalConditionsRepo.create({
//       ...dto,
//       propertyId,
//       property,
//     });
//
//     const saved = await this.rentalConditionsRepo.save(rentalConditions);
//
//     // Create custom fees if any
//     if (dto.customFees?.length) {
//       for (const fee of dto.customFees) {
//         await this.customFeesService.create(saved.id, fee);
//       }
//     }
//
//     // Return with custom fees
//     return this.findByPropertyId(propertyId);
//   }
//
//   /**
//    * Find rental conditions by property ID (returns null if not found)
//    */
//   async findByPropertyId(propertyId: string) {
//     const rentalConditions = await this.rentalConditionsRepo.findOne({
//       where: { propertyId },
//       relations: ['customFees'],
//     });
//
//     return rentalConditions;
//   }
//
//   /**
//    * Update rental conditions (create if doesn't exist)
//    * Now properly handles custom fees
//    */
//   async update(propertyId: string, dto: UpdateRentalConditionsDto) {
//     // Validate DTO
//     this.validateRentalConditionsDto(dto);
//
//     let rentalConditions = await this.findByPropertyId(propertyId);
//
//     if (!rentalConditions) {
//       // Create new if doesn't exist
//       const property = await this.propertyRepo.findOne({
//         where: { id: propertyId },
//       });
//       if (!property) {
//         throw new NotFoundException(`Property with ID ${propertyId} not found`);
//       }
//
//       rentalConditions = this.rentalConditionsRepo.create({
//         ...dto,
//         propertyId,
//         property,
//       });
//
//       const saved = await this.rentalConditionsRepo.save(rentalConditions);
//
//       // Create custom fees if any
//       if (dto.customFees?.length) {
//         for (const fee of dto.customFees) {
//           await this.customFeesService.create(saved.id, fee);
//         }
//       }
//
//       return this.findByPropertyId(propertyId);
//     } else {
//       // Update existing
//       Object.assign(rentalConditions, dto);
//       const saved = await this.rentalConditionsRepo.save(rentalConditions);
//
//       // ✅ Handle custom fees update
//       if (dto.customFees !== undefined) {
//         // Get existing custom fees
//         const existingFees = await this.customFeesService.findByRentalConditionId(saved.id);
//
//         // If customFees array is empty, delete all existing fees
//         if (dto.customFees.length === 0) {
//           if (existingFees.length > 0) {
//             await this.customFeesService.deleteByRentalConditionId(saved.id);
//           }
//         } else {
//           // For now, delete all existing and create new ones
//           // This is the simplest approach. For a more sophisticated approach,
//           // you would compare and update individual fees.
//           if (existingFees.length > 0) {
//             await this.customFeesService.deleteByRentalConditionId(saved.id);
//           }
//
//           // Create new custom fees
//           for (const fee of dto.customFees) {
//             await this.customFeesService.create(saved.id, fee);
//           }
//         }
//       }
//
//       return this.findByPropertyId(propertyId);
//     }
//   }
//
//   /**
//    * Upsert method (create or update) - for backward compatibility
//    */
//   async upsert(propertyId: string, dto: UpdateRentalConditionsDto) {
//     return this.update(propertyId, dto);
//   }
//
//   /**
//    * Delete rental conditions
//    */
//   async delete(propertyId: string) {
//     const rentalConditions = await this.findByPropertyId(propertyId);
//
//     if (!rentalConditions) {
//       throw new NotFoundException(
//         `Rental conditions not found for property with ID ${propertyId}`,
//       );
//     }
//
//     // Delete associated custom fees first
//     try {
//       await this.customFeesService.deleteByRentalConditionId(
//         rentalConditions.id,
//       );
//     } catch (error) {
//       // If no custom fees, continue
//       if (error instanceof NotFoundException) {
//         // No custom fees to delete, continue
//       } else {
//         throw error;
//       }
//     }
//
//     // Delete rental conditions
//     await this.rentalConditionsRepo.remove(rentalConditions);
//
//     return {
//       message: `Rental conditions for property ${propertyId} deleted successfully`,
//     };
//   }
//
//   /**
//    * Check if rental conditions exist for a property
//    */
//   async exists(propertyId: string): Promise<boolean> {
//     const count = await this.rentalConditionsRepo.count({
//       where: { propertyId },
//     });
//     return count > 0;
//   }
// }

// modules/properties/rental-conditions/rental-conditions.service.ts
import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { CustomFeesService } from '../custom-fees/custom-fees.service';
import { RentalConditions, FeeType } from '@entities/property/rental-conditions.entity';
import { Property } from '@entities/property/property.entity';
import { CustomFee } from '@entities/property/custom-fee.entity';
import {
  CreateRentalConditionsDto,
  UpdateRentalConditionsDto,
} from '@/common/dto/rental-conditions.dto';

@Injectable()
export class RentalConditionsService {
  constructor(
    @InjectRepository(RentalConditions)
    private readonly rentalConditionsRepo: Repository<RentalConditions>,
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
    @InjectRepository(CustomFee)
    private readonly customFeeRepo: Repository<CustomFee>,
    private readonly customFeesService: CustomFeesService,
  ) {}

  /**
   * Validate rental conditions DTO based on conditional fields
   */
  private validateRentalConditionsDto(dto: CreateRentalConditionsDto | UpdateRentalConditionsDto) {
    // Validate Miscellaneous Fee
    if (dto.hasMiscellaneousFee === false) {
      if (dto.miscellaneousType !== undefined) {
        throw new BadRequestException(
          'miscellaneousType cannot be set when hasMiscellaneousFee is false',
        );
      }
      if (dto.miscellaneousDescription !== undefined) {
        throw new BadRequestException(
          'miscellaneousDescription cannot be set when hasMiscellaneousFee is false',
        );
      }
      if (dto.miscellaneousFrequency !== undefined) {
        throw new BadRequestException(
          'miscellaneousFrequency cannot be set when hasMiscellaneousFee is false',
        );
      }
      if (dto.miscellaneousFee !== undefined) {
        throw new BadRequestException(
          'miscellaneousFee cannot be set when hasMiscellaneousFee is false',
        );
      }
    }

    // Validate Damage Fee
    if (dto.hasDamageFee === false) {
      if (dto.damageType !== undefined) {
        throw new BadRequestException(
          'damageType cannot be set when hasDamageFee is false',
        );
      }
      if (dto.damageFee !== undefined) {
        throw new BadRequestException(
          'damageFee cannot be set when hasDamageFee is false',
        );
      }
      if (dto.damageRefundable !== undefined) {
        throw new BadRequestException(
          'damageRefundable cannot be set when hasDamageFee is false',
        );
      }
      if (dto.damageDescription !== undefined) {
        throw new BadRequestException(
          'damageDescription cannot be set when hasDamageFee is false',
        );
      }
    }

    // Validate Electricity
    if (dto.electricityType === FeeType.INCLUDED) {
      if (dto.electricityFrequency !== undefined) {
        throw new BadRequestException(
          'electricityFrequency cannot be set when electricityType is INCLUDED',
        );
      }
      if (dto.electricityCalculation !== undefined) {
        throw new BadRequestException(
          'electricityCalculation cannot be set when electricityType is INCLUDED',
        );
      }
      if (dto.electricityFee !== undefined) {
        throw new BadRequestException(
          'electricityFee cannot be set when electricityType is INCLUDED',
        );
      }
    }

    // Validate Water
    if (dto.waterType === FeeType.INCLUDED) {
      if (dto.waterFrequency !== undefined) {
        throw new BadRequestException(
          'waterFrequency cannot be set when waterType is INCLUDED',
        );
      }
      if (dto.waterCalculation !== undefined) {
        throw new BadRequestException(
          'waterCalculation cannot be set when waterType is INCLUDED',
        );
      }
      if (dto.waterFee !== undefined) {
        throw new BadRequestException(
          'waterFee cannot be set when waterType is INCLUDED',
        );
      }
    }

    // Validate Waste Disposal
    if (dto.wasteDisposalType === FeeType.INCLUDED) {
      if (dto.wasteDisposalFrequency !== undefined) {
        throw new BadRequestException(
          'wasteDisposalFrequency cannot be set when wasteDisposalType is INCLUDED',
        );
      }
      if (dto.wasteDisposalCalculation !== undefined) {
        throw new BadRequestException(
          'wasteDisposalCalculation cannot be set when wasteDisposalType is INCLUDED',
        );
      }
      if (dto.wasteDisposalFee !== undefined) {
        throw new BadRequestException(
          'wasteDisposalFee cannot be set when wasteDisposalType is INCLUDED',
        );
      }
    }

    // Validate Internet
    if (dto.internetType === FeeType.INCLUDED) {
      if (dto.internetFrequency !== undefined) {
        throw new BadRequestException(
          'internetFrequency cannot be set when internetType is INCLUDED',
        );
      }
      if (dto.internetCalculation !== undefined) {
        throw new BadRequestException(
          'internetCalculation cannot be set when internetType is INCLUDED',
        );
      }
      if (dto.internetFee !== undefined) {
        throw new BadRequestException(
          'internetFee cannot be set when internetType is INCLUDED',
        );
      }
    }
  }

  /** A bill that's included, or a damage fee they've taken off, keeps none of its old amounts. */
  private leftovers(dto: UpdateRentalConditionsDto): Record<string, null> {
    const gone: string[] = [];
    for (const bill of ['electricity', 'water', 'wasteDisposal', 'internet'] as const) {
      const type = dto[`${bill}Type`];
      if (type !== undefined && type !== FeeType.SEPARATE) gone.push(`${bill}Fee`, `${bill}Frequency`, `${bill}Calculation`);
    }
    if (dto.hasDamageFee === false) gone.push('damageFee', 'damageType', 'damageDescription');
    if (dto.hasMiscellaneousFee === false) gone.push('miscellaneousFee', 'miscellaneousType', 'miscellaneousFrequency', 'miscellaneousDescription');
    return Object.fromEntries(gone.map((k) => [k, null]));
  }

  /**
   * Create rental conditions for a property
   */
  async create(propertyId: string, dto: CreateRentalConditionsDto) {
    // Validate DTO
    this.validateRentalConditionsDto(dto);

    // Check if property exists
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) {
      throw new NotFoundException(`Property with ID ${propertyId} not found`);
    }

    // Check if rental conditions already exist for this property
    const existingConditions = await this.findByPropertyId(propertyId);
    if (existingConditions) {
      throw new ConflictException(
        `Rental conditions already exist for property ${propertyId}. Use PUT to update instead.`,
      );
    }

    // Create new rental conditions
    const rentalConditions = this.rentalConditionsRepo.create({
      ...dto,
      propertyId,
      property,
    });

    const saved = await this.rentalConditionsRepo.save(rentalConditions);

    // Create custom fees if any
    if (dto.customFees?.length) {
      for (const fee of dto.customFees) {
        await this.customFeesService.create(saved.id, fee);
      }
    }

    // Return with custom fees
    return this.findByPropertyId(propertyId);
  }

  /**
   * Find rental conditions by property ID (returns null if not found)
   */
  async findByPropertyId(propertyId: string) {
    const rentalConditions = await this.rentalConditionsRepo.findOne({
      where: { propertyId },
      relations: ['customFees'],
    });

    return rentalConditions;
  }

  /**
   * Update rental conditions (create if doesn't exist)
   * Now properly handles custom fees
   */
  async update(propertyId: string, dto: UpdateRentalConditionsDto) {
    // Validate DTO
    this.validateRentalConditionsDto(dto);

    let rentalConditions = await this.findByPropertyId(propertyId);

    if (!rentalConditions) {
      // Create new if doesn't exist
      const property = await this.propertyRepo.findOne({
        where: { id: propertyId },
      });
      if (!property) {
        throw new NotFoundException(`Property with ID ${propertyId} not found`);
      }

      rentalConditions = this.rentalConditionsRepo.create({
        ...dto,
        propertyId,
        property,
      });

      const saved = await this.rentalConditionsRepo.save(rentalConditions);

      // Create custom fees if any
      if (dto.customFees?.length) {
        for (const fee of dto.customFees) {
          await this.customFeesService.create(saved.id, fee);
        }
      }

      return this.findByPropertyId(propertyId);
    } else {
      // Update existing
      // Their own fees are replaced below. Putting them on here would cut the saved ones loose.
      const { customFees: _replaced, ...own } = dto;
      Object.assign(rentalConditions, own, this.leftovers(dto));
      const saved = await this.rentalConditionsRepo.save(rentalConditions);

      // ✅ Handle custom fees update
      if (dto.customFees !== undefined) {
        // Get existing custom fees
        const existingFees = await this.customFeesService.findByRentalConditionId(saved.id);

        // If customFees array is empty, delete all existing fees
        if (dto.customFees.length === 0) {
          if (existingFees.length > 0) {
            await this.customFeesService.deleteByRentalConditionId(saved.id);
          }
        } else {
          // For now, delete all existing and create new ones
          // This is the simplest approach. For a more sophisticated approach,
          // you would compare and update individual fees.
          if (existingFees.length > 0) {
            await this.customFeesService.deleteByRentalConditionId(saved.id);
          }

          // Create new custom fees
          for (const fee of dto.customFees) {
            await this.customFeesService.create(saved.id, fee);
          }
        }
      }

      return this.findByPropertyId(propertyId);
    }
  }

  /**
   * Upsert method (create or update) - for backward compatibility
   */
  async upsert(propertyId: string, dto: UpdateRentalConditionsDto) {
    return this.update(propertyId, dto);
  }

  /**
   * Delete rental conditions
   */
  async delete(propertyId: string) {
    const rentalConditions = await this.findByPropertyId(propertyId);

    if (!rentalConditions) {
      throw new NotFoundException(
        `Rental conditions not found for property with ID ${propertyId}`,
      );
    }

    // Delete associated custom fees first
    try {
      await this.customFeesService.deleteByRentalConditionId(
        rentalConditions.id,
      );
    } catch (error) {
      // If no custom fees, continue
      if (error instanceof NotFoundException) {
        // No custom fees to delete, continue
      } else {
        throw error;
      }
    }

    // Delete rental conditions
    await this.rentalConditionsRepo.remove(rentalConditions);

    return {
      message: `Rental conditions for property ${propertyId} deleted successfully`,
    };
  }

  /**
   * Check if rental conditions exist for a property
   */
  async exists(propertyId: string): Promise<boolean> {
    const count = await this.rentalConditionsRepo.count({
      where: { propertyId },
    });
    return count > 0;
  }
}