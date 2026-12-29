// common/dto/property.dto.ts
import {
  IsEnum,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  ArrayMaxSize,
  IsInt,
  ValidateNested,
  IsNumber,
  IsUUID,
  IsDecimal,
  IsArray,
  IsNotEmpty,
  Min,
  Max,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  PropertyStatus,
  PropertyType,
  ListingType,
} from '@entities/property/property.entity';
import { SpaceOverviewResponseDto } from './space-overview.dto';
import { AreaResponseDto } from './area.dto';
import { AmenitiesResponseDto } from './amenities.dto';
import { RentalConditionsResponseDto } from './rental-conditions.dto';
import { RulesPreferencesResponseDto } from './rules-preferences.dto';
import { MediaResponseDto } from './media.dto';
import { LIGHT, RAIN, WATER, type Light, type Rain, type Water } from '@/modules/living/living-rules';

/** What the landlord says about living there. Sent whole; a draft may still miss some. */
export class LivingDto {
  @IsOptional()
  @IsIn(LIGHT)
  light?: Light | null;

  @IsOptional()
  @IsIn(RAIN)
  rain?: Rain | null;

  @IsOptional()
  @IsIn(WATER)
  water?: Water | null;
}

export class NearbyDto {
  @IsString()
  @MaxLength(80)
  name: string;

  @IsInt()
  @Min(1)
  @Max(60)
  minutes: number;
}

export class CreatePropertyDto {
  @ApiProperty({
    example: '123e4567-e89b-12d3-a456-426614174000',
    description: 'Landlord ID',
  })
  @IsUUID()
  @IsNotEmpty()
  landlordId: string;



  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(80, { message: 'Keep the title to 80 characters' })
  title?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(80)
  flat?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4)
  @ValidateNested({ each: true })
  @Type(() => NearbyDto)
  nearby?: NearbyDto[];

  @ApiPropertyOptional({ example: 'Lagos' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  lga?: string;

  @ApiPropertyOptional({ example: 'Lagos' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  state?: string;

  @ApiPropertyOptional({ example: 'Nigeria' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  country?: string;

  @ApiPropertyOptional({ example: '123 Main Street' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @ApiPropertyOptional({ example: 'Victoria Island' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  street?: string;

  @ApiPropertyOptional({ example: '100001' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  zipCode?: string;

  @ApiPropertyOptional({ example: 7.3027, description: "Latitude of the home's gate" })
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({ example: 5.1365, description: "Longitude of the home's gate" })
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @ApiPropertyOptional({ enum: PropertyType })
  @IsOptional()
  @IsEnum(PropertyType)
  propertyType?: PropertyType;

  @ApiPropertyOptional({ enum: ListingType })
  @IsOptional()
  @IsEnum(ListingType)
  listingType?: ListingType;

  @ApiPropertyOptional({ example: 1500000 })
  @IsOptional()
  @IsNumber()
  @Min(0, { message: "The rent can't be less than 0" })
  price?: number;

  @ApiPropertyOptional({ example: 'NGN' })
  @IsOptional()
  @IsString()
  currency?: string;

  @ApiPropertyOptional({ example: 12, description: 'Rental period in months' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(60)
  period?: number;
}

export class UpdatePropertyDto {
  @IsOptional()
  @ValidateNested()
  @Type(() => LivingDto)
  living?: LivingDto;


  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(80, { message: 'Keep the title to 80 characters' })
  title?: string;

  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(80)
  flat?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(4)
  @ValidateNested({ each: true })
  @Type(() => NearbyDto)
  nearby?: NearbyDto[];

  @ApiPropertyOptional({ example: 'Lagos' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  lga?: string;

  @ApiPropertyOptional({ example: 'Lagos' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  state?: string;

  @ApiPropertyOptional({ example: 'Nigeria' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  country?: string;

  @ApiPropertyOptional({ example: '123 Main Street' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  street?: string;

  @ApiPropertyOptional({ example: 7.3027, description: "Latitude of the home's gate" })
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  latitude?: number;

  @ApiPropertyOptional({ example: 5.1365, description: "Longitude of the home's gate" })
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  longitude?: number;

  @ApiPropertyOptional({ enum: PropertyType })
  @IsOptional()
  @IsEnum(PropertyType)
  propertyType?: PropertyType;

  @ApiPropertyOptional({ enum: ListingType })
  @IsOptional()
  @IsEnum(ListingType)
  listingType?: ListingType;

  @ApiPropertyOptional({ example: 1500000 })
  @IsOptional()
  @IsNumber()
  @Min(0, { message: "The rent can't be less than 0" })
  price?: number;

  @ApiPropertyOptional({ example: 'NGN' })
  @IsOptional()
  @IsString()
  currency?: string;

  @ApiPropertyOptional({ example: 12 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(60)
  period?: number;
}

export class PropertyResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  landlordId: string;

  @ApiProperty({ enum: PropertyStatus })
  status: PropertyStatus;

  @ApiProperty({ nullable: true })
  lga: string;

  @ApiProperty({ nullable: true })
  state: string;

  @ApiProperty({ nullable: true })
  country: string;

  @ApiProperty({ nullable: true })
  address: string;

  @ApiProperty({ enum: PropertyType, nullable: true })
  propertyType: PropertyType;

  @ApiProperty({ enum: ListingType, nullable: true })
  listingType: ListingType;

  @ApiProperty({ nullable: true })
  price: number;

  @ApiProperty({ nullable: true })
  currency: string;

  @ApiProperty({ nullable: true })
  period: number;

  @ApiProperty({ nullable: true })
  verifiedAt: Date;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  @ApiProperty({ type: SpaceOverviewResponseDto, nullable: true })
  spaceOverview?: SpaceOverviewResponseDto;

  @ApiProperty({ type: AreaResponseDto, nullable: true })
  area?: AreaResponseDto;

  @ApiProperty({ type: AmenitiesResponseDto, nullable: true })
  amenities?: AmenitiesResponseDto;

  @ApiProperty({ type: RentalConditionsResponseDto, nullable: true })
  rentalConditions?: RentalConditionsResponseDto;

  @ApiProperty({ type: RulesPreferencesResponseDto, nullable: true })
  rulesPreferences?: RulesPreferencesResponseDto;

  @ApiProperty({ type: MediaResponseDto, nullable: true })
  media?: MediaResponseDto;
}
