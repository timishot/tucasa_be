// common/dto/space-overview.dto.ts
import {
  ArrayMaxSize,
  IsEnum,
  IsIn,
  MaxLength,
  ValidateNested,
  IsOptional,
  IsNumber,
  IsBoolean,
  IsArray,
  IsString,
  IsUUID,
  Min,
  Max,
} from 'class-validator';
import { RoomDto } from './room.dto';
import type { Furnishing } from '@entities/property/space-overview.entity';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { HousemateGender } from '@entities/property/space-overview.entity';
import { Type } from 'class-transformer';

export class CreateSpaceOverviewDto {
  @ApiPropertyOptional({
    example: 120,
    description: 'Property size in square meters',
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  propertySize?: number;

  @ApiPropertyOptional({ example: '3', description: 'Number of bedrooms' })
  @IsOptional()
  @IsString()
  numberOfBedrooms?: string;

  @ApiPropertyOptional({ example: '2', description: 'Number of housemates' })
  @IsOptional()
  @IsString()
  housemateCount?: string;

  @ApiPropertyOptional({
    enum: HousemateGender,
    description: 'Preferred housemate gender',
  })
  @IsOptional()
  @IsEnum(HousemateGender)
  housemateGender?: HousemateGender;

  @ApiPropertyOptional({
    example: 'Students, Professionals',
    description: 'Who the property is suitable for',
  })
  @IsOptional()
  @IsString()
  suitableFor?: string;

  @ApiPropertyOptional({
    example: 'Spacious 3-bedroom apartment with modern finishes...',
    description: 'Detailed description of the space',
  })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({
    example: true,
    description: 'Are bedrooms furnished?',
  })
  @IsOptional()
  @IsBoolean()
  @Type(() => Boolean)
  bedroomFurnished?: boolean;

  @ApiPropertyOptional({
    example: ['Built-in wardrobe', 'Study desk', 'Air conditioner'],
    type: [String],
    description: 'Bedroom features and amenities',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  bedroomFeatures?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(40)
  floor?: string;

  @IsOptional()
  @IsIn(['no', 'partly', 'fully'])
  furnishing?: Furnishing;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => RoomDto)
  rooms?: RoomDto[];
}

export class UpdateSpaceOverviewDto {
  @ApiPropertyOptional({ example: 120 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Type(() => Number)
  propertySize?: number;

  @ApiPropertyOptional({ example: '3' })
  @IsOptional()
  @IsString()
  numberOfBedrooms?: string;

  @ApiPropertyOptional({ example: '2' })
  @IsOptional()
  @IsString()
  housemateCount?: string;

  @ApiPropertyOptional({ enum: HousemateGender })
  @IsOptional()
  @IsEnum(HousemateGender)
  housemateGender?: HousemateGender;

  @ApiPropertyOptional({ example: 'Students, Professionals' })
  @IsOptional()
  @IsString()
  suitableFor?: string;

  @ApiPropertyOptional({ example: 'Spacious 3-bedroom apartment...' })
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  @Type(() => Boolean)
  bedroomFurnished?: boolean;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  bedroomFeatures?: string[];

  @IsOptional()
  @IsString()
  @MaxLength(40)
  floor?: string;

  @IsOptional()
  @IsIn(['no', 'partly', 'fully'])
  furnishing?: Furnishing;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(40)
  @ValidateNested({ each: true })
  @Type(() => RoomDto)
  rooms?: RoomDto[];
}

export class SpaceOverviewResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  propertyId: string;

  @ApiProperty({ nullable: true })
  propertySize: number;

  @ApiProperty({ nullable: true })
  numberOfBedrooms: string;

  @ApiProperty({ nullable: true })
  housemateCount: string;

  @ApiProperty({ enum: HousemateGender, nullable: true })
  housemateGender: HousemateGender;

  @ApiProperty({ nullable: true })
  suitableFor: string;

  @ApiProperty({ nullable: true })
  description: string;

  @ApiProperty()
  bedroomFurnished: boolean;

  @ApiProperty({ type: [String] })
  bedroomFeatures: string[];

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}

// Optional: DTO for basic info (for listing pages)
export class SpaceOverviewBasicDto {
  @ApiProperty({ nullable: true })
  propertySize: number;

  @ApiProperty({ nullable: true })
  numberOfBedrooms: string;

  @ApiProperty({ nullable: true })
  housemateCount: string;

  @ApiProperty({ enum: HousemateGender, nullable: true })
  housemateGender: HousemateGender;
}
