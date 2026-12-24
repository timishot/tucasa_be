// common/dto/amenities.dto.ts
import {
  ArrayMaxSize,
  MaxLength,
  IsEnum,
  IsOptional,
  IsBoolean,
  IsString,
  IsArray,
  IsUUID,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { WashingMachineType } from '@entities/property/amenities.entity';

export class CreateAmenitiesDto {
  // Utilities
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  hasWifi?: boolean;

  @ApiPropertyOptional({ example: '100 Mbps' })
  @IsOptional()
  @IsString()
  wifiSpeed?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  hasElectricity?: boolean;

  @ApiPropertyOptional({ example: 'Generator, Solar' })
  @IsOptional()
  @IsString()
  backupPower?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  hasWater?: boolean;

  @ApiPropertyOptional({ example: 'Well, Municipal' })
  @IsOptional()
  @IsString()
  waterSource?: string;

  // Climate Control
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  hasAirConditioning?: boolean;

  @ApiPropertyOptional({ example: 'Split, Central' })
  @IsOptional()
  @IsString()
  acType?: string;

  @ApiPropertyOptional({ example: ['Ceiling fan', 'Standing fan'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  fans?: string[];

  // Laundry
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  hasWashingMachine?: boolean;

  @ApiPropertyOptional({ enum: WashingMachineType })
  @IsOptional()
  @IsEnum(WashingMachineType)
  washingMachineType?: WashingMachineType;

  @ApiPropertyOptional({ example: ['Dry cleaning service'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  otherLaundry?: string[];

  // Recreation & Security
  @ApiPropertyOptional({ example: ['Swimming pool', 'Gym'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  recreation?: string[];

  @ApiPropertyOptional({ example: ['CCTV', 'Security guard'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  security?: string[];

  @ApiPropertyOptional({ example: ['Wheelchair access'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  accessibility?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(60)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  features?: string[];
}

export class UpdateAmenitiesDto {
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  hasWifi?: boolean;

  @ApiPropertyOptional({ example: '100 Mbps' })
  @IsOptional()
  @IsString()
  wifiSpeed?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  hasElectricity?: boolean;

  @ApiPropertyOptional({ example: 'Generator, Solar' })
  @IsOptional()
  @IsString()
  backupPower?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  hasWater?: boolean;

  @ApiPropertyOptional({ example: 'Well, Municipal' })
  @IsOptional()
  @IsString()
  waterSource?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  hasAirConditioning?: boolean;

  @ApiPropertyOptional({ example: 'Split, Central' })
  @IsOptional()
  @IsString()
  acType?: string;

  @ApiPropertyOptional({ example: ['Ceiling fan', 'Standing fan'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  fans?: string[];

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  hasWashingMachine?: boolean;

  @ApiPropertyOptional({ enum: WashingMachineType })
  @IsOptional()
  @IsEnum(WashingMachineType)
  washingMachineType?: WashingMachineType;

  @ApiPropertyOptional({ example: ['Dry cleaning service'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  otherLaundry?: string[];

  @ApiPropertyOptional({ example: ['Swimming pool', 'Gym'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  recreation?: string[];

  @ApiPropertyOptional({ example: ['CCTV', 'Security guard'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  security?: string[];

  @ApiPropertyOptional({ example: ['Wheelchair access'] })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  accessibility?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(60)
  @IsString({ each: true })
  @MaxLength(60, { each: true })
  features?: string[];
}

export class AmenitiesResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  propertyId: string;

  @ApiProperty()
  hasWifi: boolean;

  @ApiProperty({ nullable: true })
  wifiSpeed: string;

  @ApiProperty()
  hasElectricity: boolean;

  @ApiProperty({ nullable: true })
  backupPower: string;

  @ApiProperty()
  hasWater: boolean;

  @ApiProperty({ nullable: true })
  waterSource: string;

  @ApiProperty()
  hasAirConditioning: boolean;

  @ApiProperty({ nullable: true })
  acType: string;

  @ApiProperty({ type: [String] })
  fans: string[];

  @ApiProperty()
  hasWashingMachine: boolean;

  @ApiProperty({ enum: WashingMachineType })
  washingMachineType: WashingMachineType;

  @ApiProperty({ type: [String] })
  otherLaundry: string[];

  @ApiProperty({ type: [String] })
  recreation: string[];

  @ApiProperty({ type: [String] })
  security: string[];

  @ApiProperty({ type: [String] })
  accessibility: string[];

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}
