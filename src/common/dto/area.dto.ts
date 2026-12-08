// // common/dto/area.dto.ts
// import {
//   IsEnum,
//   IsOptional,
//   IsNumber,
//   IsBoolean,
//   IsArray,
//   IsString,
//   IsUUID,
//   ValidateIf,
//   Min,
//   Max,
// } from 'class-validator';
// import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
// import { AccessType } from '@entities/property/area.entity';
//
// export class CreateAreaDto {
//   // Kitchen
//   @ApiPropertyOptional({ enum: AccessType, description: 'Kitchen access type' })
//   @IsOptional()
//   @IsEnum(AccessType)
//   kitchenType?: AccessType;
//
//   @ApiPropertyOptional({
//     example: 2,
//     description: 'Number of people sharing kitchen',
//     minimum: 1,
//   })
//   @ValidateIf((dto) => dto.kitchenType === AccessType.SHARED)
//   @IsOptional()
//   @IsNumber()
//   @Min(1)
//   @Max(20)
//   kitchenSharedNumber?: number;
//
//   @ApiPropertyOptional({
//     example: ['Gas stove', 'Microwave', 'Refrigerator'],
//     type: [String],
//   })
//   @ValidateIf((dto) => dto.kitchenType && dto.kitchenType !== AccessType.NONE)
//   @IsOptional()
//   @IsArray()
//   @IsString({ each: true })
//   kitchenAmenities?: string[];
//
//   // Toilet
//   @ApiPropertyOptional({ enum: AccessType, description: 'Toilet access type' })
//   @IsEnum(AccessType)
//   toiletType?: AccessType;
//
//   @ApiPropertyOptional({
//     example: 2,
//     description: 'Number of toilets',
//     minimum: 1,
//   })
//   @ValidateIf((dto) => dto.toiletType !== AccessType.NONE)
//   @IsOptional()
//   @IsNumber()
//   @Min(1)
//   @Max(20)
//   toiletNumber?: number;
//
//   @ApiPropertyOptional({
//     example: 3,
//     description: 'Number of people sharing toilet',
//     minimum: 1,
//   })
//   @ValidateIf((dto) => dto.toiletType === AccessType.SHARED)
//   @IsNumber()
//   @Min(1)
//   @Max(20)
//   toiletSharedNumber?: number;
//
//   // Bathroom
//   @ApiPropertyOptional({
//     enum: AccessType,
//     description: 'Bathroom access type',
//   })
//   @IsOptional()
//   @IsEnum(AccessType)
//   bathroomType?: AccessType;
//
//   @ApiPropertyOptional({
//     example: 2,
//     description: 'Number of bathrooms',
//     minimum: 1,
//   })
//   @ValidateIf((dto) => dto.bathroomType !== AccessType.NONE)
//   @IsNumber()
//   @Min(1)
//   @Max(10)
//   bathroomNumber?: number;
//
//   @ApiPropertyOptional({
//     example: 3,
//     description: 'Number of people sharing bathroom',
//     minimum: 1,
//   })
//   @ValidateIf((dto) => dto.bathroomType === AccessType.SHARED)
//   @IsNumber()
//   @Min(1)
//   @Max(20)
//   bathroomSharedNumber?: number;
//
//   @ApiPropertyOptional({
//     example: ['Bathtub', 'Shower', 'Water heater'],
//     type: [String],
//   })
//   @ValidateIf((dto) => dto.bathroomType && dto.bathroomType !== AccessType.NONE)
//   @IsOptional()
//   @IsArray()
//   @IsString({ each: true })
//   bathroomAmenities?: string[];
//
//   // Living Room
//   @ApiPropertyOptional({
//     enum: AccessType,
//     description: 'Living room access type',
//   })
//   @IsOptional()
//   @IsEnum(AccessType)
//   livingRoomType?: AccessType;
//
//   @ApiPropertyOptional({
//     example: true,
//     description: 'Is living room furnished? (for PRIVATE or SHARED)',
//   })
//   @ValidateIf(
//     (dto) => dto.livingRoomType && dto.livingRoomType !== AccessType.NONE,
//   )
//   @IsOptional()
//   @IsBoolean()
//   livingRoomFurnished?: boolean;
//
//   @ApiPropertyOptional({
//     example: ['Sofa', 'TV', 'Coffee table'],
//     type: [String],
//     description: 'Living room amenities (for PRIVATE or SHARED)',
//   })
//   @ValidateIf(
//     (dto) => dto.livingRoomType && dto.livingRoomType !== AccessType.NONE,
//   )
//   @IsOptional()
//   @IsArray()
//   @IsString({ each: true })
//   livingRoomAmenities?: string[];
//
//   // Additional Spaces
//   @ApiPropertyOptional({
//     example: ['Balcony', 'Terrace', 'Garden'],
//     type: [String],
//   })
//   @IsOptional()
//   @IsArray()
//   @IsString({ each: true })
//   additionalSpaces?: string[];
// }
//
// export class UpdateAreaDto {
//   @ApiPropertyOptional({ enum: AccessType })
//   @IsOptional()
//   @IsEnum(AccessType)
//   kitchenType?: AccessType;
//
//   @ApiPropertyOptional()
//   @ValidateIf((dto) => dto.kitchenType === AccessType.SHARED)
//   @IsOptional()
//   @IsNumber()
//   @Min(1)
//   @Max(20)
//   kitchenSharedNumber?: number;
//
//   @ApiPropertyOptional({ type: [String] })
//   @ValidateIf((dto) => dto.kitchenType && dto.kitchenType !== AccessType.NONE)
//   @IsOptional()
//   @IsArray()
//   @IsString({ each: true })
//   kitchenAmenities?: string[];
//
//   @ApiPropertyOptional({ enum: AccessType })
//   @IsOptional()
//   @IsEnum(AccessType)
//   toiletType?: AccessType;
//
//   @ApiPropertyOptional()
//   @ValidateIf((dto) => dto.toiletType !== AccessType.NONE)
//   @IsOptional()
//   @IsNumber()
//   @Min(1)
//   @Max(10)
//   toiletNumber?: number;
//
//   @ApiPropertyOptional()
//   @ValidateIf((dto) => dto.toiletType === AccessType.SHARED)
//   @IsOptional()
//   @IsNumber()
//   @Min(1)
//   @Max(20)
//   toiletSharedNumber?: number;
//
//   @ApiPropertyOptional({ enum: AccessType })
//   @IsOptional()
//   @IsEnum(AccessType)
//   bathroomType?: AccessType;
//
//   @ApiPropertyOptional()
//   @ValidateIf((dto) => dto.bathroomType !== AccessType.NONE)
//   @IsOptional()
//   @IsNumber()
//   @Min(1)
//   @Max(10)
//   bathroomNumber?: number;
//
//   @ApiPropertyOptional()
//   @ValidateIf((dto) => dto.bathroomType === AccessType.SHARED)
//   @IsOptional()
//   @IsNumber()
//   @Min(1)
//   @Max(20)
//   bathroomSharedNumber?: number;
//
//   @ApiPropertyOptional({ type: [String] })
//   @ValidateIf((dto) => dto.bathroomType && dto.bathroomType !== AccessType.NONE)
//   @IsOptional()
//   @IsArray()
//   @IsString({ each: true })
//   bathroomAmenities?: string[];
//
//   @ApiPropertyOptional({ enum: AccessType })
//   @IsOptional()
//   @IsEnum(AccessType)
//   livingRoomType?: AccessType;
//
//   @ApiPropertyOptional()
//   @ValidateIf(
//     (dto) => dto.livingRoomType && dto.livingRoomType !== AccessType.NONE,
//   )
//   @IsOptional()
//   @IsBoolean()
//   livingRoomFurnished?: boolean;
//
//   @ApiPropertyOptional({ type: [String] })
//   @ValidateIf(
//     (dto) => dto.livingRoomType && dto.livingRoomType !== AccessType.NONE,
//   )
//   @IsOptional()
//   @IsArray()
//   @IsString({ each: true })
//   livingRoomAmenities?: string[];
//
//   @ApiPropertyOptional({ type: [String] })
//   @IsOptional()
//   @IsArray()
//   @IsString({ each: true })
//   additionalSpaces?: string[];
// }
//
// export class AreaResponseDto {
//   @ApiProperty()
//   id: string;
//
//   @ApiProperty()
//   propertyId: string;
//
//   @ApiProperty({ enum: AccessType })
//   kitchenType: AccessType;
//
//   @ApiProperty({ nullable: true })
//   kitchenSharedNumber: number;
//
//   @ApiProperty({ type: [String] })
//   kitchenAmenities: string[];
//
//   @ApiProperty({ enum: AccessType })
//   toiletType: AccessType;
//
//   @ApiProperty({ nullable: true })
//   toiletNumber: number;
//
//   @ApiProperty({ nullable: true })
//   toiletSharedNumber: number;
//
//   @ApiProperty({ enum: AccessType })
//   bathroomType: AccessType;
//
//   @ApiProperty({ nullable: true })
//   bathroomNumber: number;
//
//   @ApiProperty({ nullable: true })
//   bathroomSharedNumber: number;
//
//   @ApiProperty({ type: [String] })
//   bathroomAmenities: string[];
//
//   @ApiProperty({ enum: AccessType })
//   livingRoomType: AccessType;
//
//   @ApiProperty()
//   livingRoomFurnished: boolean;
//
//   @ApiProperty({ type: [String] })
//   livingRoomAmenities: string[];
//
//   @ApiProperty({ type: [String] })
//   additionalSpaces: string[];
//
//   @ApiProperty()
//   createdAt: Date;
//
//   @ApiProperty()
//   updatedAt: Date;
// }

// common/dto/area.dto.ts
import {
  IsEnum,
  IsOptional,
  IsNumber,
  IsBoolean,
  IsArray,
  IsString,
  IsUUID,
  ValidateIf,
  Min,
  Max,
  IsDefined,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AccessType, LivingRoomAccessType } from '@entities/property/area.entity';

export class CreateAreaDto {
  // ==================== Kitchen (No NONE option) ====================
  @ApiPropertyOptional({
    enum: AccessType,
    description: 'Kitchen access type',
    default: AccessType.PRIVATE
  })
  @IsOptional()
  @IsEnum(AccessType)
  kitchenType?: AccessType;

  @ApiPropertyOptional({
    example: 2,
    description: 'Number of people sharing kitchen (required for SHARED)',
    minimum: 1,
  })
  @ValidateIf((dto) => dto.kitchenType === AccessType.SHARED)
  @IsDefined()
  @IsNumber()
  @Min(1)
  @Max(20)
  kitchenSharedNumber?: number;

  @ApiPropertyOptional({
    example: ['Gas stove', 'Microwave', 'Refrigerator'],
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  kitchenAmenities?: string[];

  // ==================== Toilet (No NONE option) ====================
  @ApiPropertyOptional({
    enum: AccessType,
    description: 'Toilet access type',
    default: AccessType.PRIVATE
  })
  @IsOptional()
  @IsEnum(AccessType)
  toiletType?: AccessType;

  @ApiPropertyOptional({
    example: 2,
    description: 'Number of toilets',
    minimum: 1,
  })
  @ValidateIf((dto) => dto.toiletType !== undefined)
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(20)
  toiletNumber?: number;

  @ApiPropertyOptional({
    example: 3,
    description: 'Number of people sharing toilet (required for SHARED)',
    minimum: 1,
  })
  @ValidateIf((dto) => dto.toiletType === AccessType.SHARED)
  @IsDefined()
  @IsNumber()
  @Min(1)
  @Max(20)
  toiletSharedNumber?: number;

  // ==================== Bathroom (No NONE option) ====================
  @ApiPropertyOptional({
    enum: AccessType,
    description: 'Bathroom access type',
    default: AccessType.PRIVATE
  })
  @IsOptional()
  @IsEnum(AccessType)
  bathroomType?: AccessType;

  @ApiPropertyOptional({
    example: 2,
    description: 'Number of bathrooms',
    minimum: 1,
  })
  @ValidateIf((dto) => dto.bathroomType !== undefined)
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(10)
  bathroomNumber?: number;

  @ApiPropertyOptional({
    example: 3,
    description: 'Number of people sharing bathroom (required for SHARED)',
    minimum: 1,
  })
  @ValidateIf((dto) => dto.bathroomType === AccessType.SHARED)
  @IsDefined()
  @IsNumber()
  @Min(1)
  @Max(20)
  bathroomSharedNumber?: number;

  @ApiPropertyOptional({
    example: ['Bathtub', 'Shower', 'Water heater'],
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  bathroomAmenities?: string[];

  // ==================== Living Room (Has NONE option) ====================
  @ApiPropertyOptional({
    enum: LivingRoomAccessType,
    description: 'Living room access type',
    default: LivingRoomAccessType.NONE
  })
  @IsOptional()
  @IsEnum(LivingRoomAccessType)
  livingRoomType?: LivingRoomAccessType;

  @ApiPropertyOptional({
    example: true,
    description: 'Is living room furnished? (for PRIVATE or SHARED)',
  })
  @ValidateIf((dto) => dto.livingRoomType && dto.livingRoomType !== LivingRoomAccessType.NONE)
  @IsOptional()
  @IsBoolean()
  livingRoomFurnished?: boolean;

  @ApiPropertyOptional({
    example: ['Sofa', 'TV', 'Coffee table'],
    type: [String],
    description: 'Living room amenities (for PRIVATE or SHARED)',
  })
  @ValidateIf((dto) => dto.livingRoomType && dto.livingRoomType !== LivingRoomAccessType.NONE)
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  livingRoomAmenities?: string[];

  // ==================== Additional Spaces ====================
  @ApiPropertyOptional({
    example: ['Balcony', 'Terrace', 'Garden'],
    type: [String],
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  additionalSpaces?: string[];
}

export class UpdateAreaDto {
  @ApiPropertyOptional({ enum: AccessType })
  @IsOptional()
  @IsEnum(AccessType)
  kitchenType?: AccessType;

  @ApiPropertyOptional()
  @ValidateIf((dto) => dto.kitchenType === AccessType.SHARED)
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(20)
  kitchenSharedNumber?: number;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  kitchenAmenities?: string[];

  @ApiPropertyOptional({ enum: AccessType })
  @IsOptional()
  @IsEnum(AccessType)
  toiletType?: AccessType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(10)
  toiletNumber?: number;

  @ApiPropertyOptional()
  @ValidateIf((dto) => dto.toiletType === AccessType.SHARED)
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(20)
  toiletSharedNumber?: number;

  @ApiPropertyOptional({ enum: AccessType })
  @IsOptional()
  @IsEnum(AccessType)
  bathroomType?: AccessType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(10)
  bathroomNumber?: number;

  @ApiPropertyOptional()
  @ValidateIf((dto) => dto.bathroomType === AccessType.SHARED)
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(20)
  bathroomSharedNumber?: number;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  bathroomAmenities?: string[];

  @ApiPropertyOptional({ enum: LivingRoomAccessType })
  @IsOptional()
  @IsEnum(LivingRoomAccessType)
  livingRoomType?: LivingRoomAccessType;

  @ApiPropertyOptional()
  @ValidateIf((dto) => dto.livingRoomType && dto.livingRoomType !== LivingRoomAccessType.NONE)
  @IsOptional()
  @IsBoolean()
  livingRoomFurnished?: boolean;

  @ApiPropertyOptional({ type: [String] })
  @ValidateIf((dto) => dto.livingRoomType && dto.livingRoomType !== LivingRoomAccessType.NONE)
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  livingRoomAmenities?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  additionalSpaces?: string[];
}

export class AreaResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  propertyId: string;

  @ApiProperty({ enum: AccessType })
  kitchenType: AccessType;

  @ApiProperty({ nullable: true })
  kitchenSharedNumber: number;

  @ApiProperty({ type: [String], nullable: true })
  kitchenAmenities: string[];

  @ApiProperty({ enum: AccessType })
  toiletType: AccessType;

  @ApiProperty({ nullable: true })
  toiletNumber: number;

  @ApiProperty({ nullable: true })
  toiletSharedNumber: number;

  @ApiProperty({ enum: AccessType })
  bathroomType: AccessType;

  @ApiProperty({ nullable: true })
  bathroomNumber: number;

  @ApiProperty({ nullable: true })
  bathroomSharedNumber: number;

  @ApiProperty({ type: [String], nullable: true })
  bathroomAmenities: string[];

  @ApiProperty({ enum: LivingRoomAccessType })
  livingRoomType: LivingRoomAccessType;

  @ApiProperty()
  livingRoomFurnished: boolean;

  @ApiProperty({ type: [String], nullable: true })
  livingRoomAmenities: string[];

  @ApiProperty({ type: [String], nullable: true })
  additionalSpaces: string[];

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}
