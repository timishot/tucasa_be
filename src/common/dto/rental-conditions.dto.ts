// common/dto/rental-conditions.dto.ts
import {
  IsEnum,
  IsOptional,
  IsBoolean,
  IsString,
  IsUUID,
  IsNumber,
  ValidateNested,
  IsArray,
  ArrayMaxSize,
  MaxLength,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  FeeType,
  Frequency,
  CalculationType,
  CancellationPolicy,
  DamageType,
} from '@entities/property/rental-conditions.entity';
import { Type } from 'class-transformer';
import { IsNaira } from '@/common/validators/is-naira';
import { CreateCustomFeeDto, CustomFeeResponseDto, MOST_FEES, TOO_MANY_FEES } from './custom-fee.dto';

export class CreateRentalConditionsDto {
  // @ApiPropertyOptional({ example: '1500000', description: 'Rental price' })
  // @IsOptional()
  // @IsString()
  // price?: string;

  // Miscellaneous Fee
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  hasMiscellaneousFee?: boolean;

  @ApiPropertyOptional({ enum: FeeType })
  @IsOptional()
  @IsEnum(FeeType)
  miscellaneousType?: FeeType;

  @ApiPropertyOptional({ example: 'Cleaning fee' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  miscellaneousDescription?: string;

  @ApiPropertyOptional({ enum: Frequency })
  @IsOptional()
  @IsEnum(Frequency)
  miscellaneousFrequency?: Frequency;

  @ApiPropertyOptional({ example: '50000' })
  @IsOptional()
  @IsNaira()
  miscellaneousFee?: string;

  // Damage Fee
  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  hasDamageFee?: boolean;

  @ApiPropertyOptional({ enum: DamageType })
  @IsOptional()
  @IsEnum(DamageType)
  damageType?: DamageType;

  @ApiPropertyOptional({ example: '100000' })
  @IsOptional()
  @IsNaira()
  damageFee?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  damageRefundable?: boolean;

  @ApiPropertyOptional({ example: 'Security deposit' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  damageDescription?: string;

  // Cancellation Policy
  @ApiPropertyOptional({
    enum: CancellationPolicy,
    default: CancellationPolicy.MODERATE,
  })
  @IsOptional()
  @IsEnum(CancellationPolicy)
  cancellationPolicy?: CancellationPolicy;

  // Electricity
  @ApiPropertyOptional({ enum: FeeType, default: FeeType.INCLUDED })
  @IsOptional()
  @IsEnum(FeeType)
  electricityType?: FeeType;

  @ApiPropertyOptional({ enum: Frequency })
  @IsOptional()
  @IsEnum(Frequency)
  electricityFrequency?: Frequency;

  @ApiPropertyOptional({ enum: CalculationType })
  @IsOptional()
  @IsEnum(CalculationType)
  electricityCalculation?: CalculationType;

  @ApiPropertyOptional({ example: '5000' })
  @IsOptional()
  @IsNaira()
  electricityFee?: string;

  // Water
  @ApiPropertyOptional({ enum: FeeType, default: FeeType.INCLUDED })
  @IsOptional()
  @IsEnum(FeeType)
  waterType?: FeeType;

  @ApiPropertyOptional({ enum: Frequency })
  @IsOptional()
  @IsEnum(Frequency)
  waterFrequency?: Frequency;

  @ApiPropertyOptional({ enum: CalculationType })
  @IsOptional()
  @IsEnum(CalculationType)
  waterCalculation?: CalculationType;

  @ApiPropertyOptional({ example: '3000' })
  @IsOptional()
  @IsNaira()
  waterFee?: string;

  // Waste Disposal
  @ApiPropertyOptional({ enum: FeeType, default: FeeType.INCLUDED })
  @IsOptional()
  @IsEnum(FeeType)
  wasteDisposalType?: FeeType;

  @ApiPropertyOptional({ enum: Frequency })
  @IsOptional()
  @IsEnum(Frequency)
  wasteDisposalFrequency?: Frequency;

  @ApiPropertyOptional({ enum: CalculationType })
  @IsOptional()
  @IsEnum(CalculationType)
  wasteDisposalCalculation?: CalculationType;

  @ApiPropertyOptional({ example: '2000' })
  @IsOptional()
  @IsNaira()
  wasteDisposalFee?: string;

  // Internet
  @ApiPropertyOptional({ enum: FeeType, default: FeeType.INCLUDED })
  @IsOptional()
  @IsEnum(FeeType)
  internetType?: FeeType;

  @ApiPropertyOptional({ enum: Frequency })
  @IsOptional()
  @IsEnum(Frequency)
  internetFrequency?: Frequency;

  @ApiPropertyOptional({ enum: CalculationType })
  @IsOptional()
  @IsEnum(CalculationType)
  internetCalculation?: CalculationType;

  @ApiPropertyOptional({ example: '10000' })
  @IsOptional()
  @IsNaira()
  internetFee?: string;

  @ApiPropertyOptional({ type: [CreateCustomFeeDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MOST_FEES, { message: TOO_MANY_FEES })
  @ValidateNested({ each: true })
  @Type(() => CreateCustomFeeDto)
  customFees?: CreateCustomFeeDto[];
}

export class UpdateRentalConditionsDto {
  // @ApiPropertyOptional({ example: '1500000' })
  // @IsOptional()
  // @IsString()
  // price?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  hasMiscellaneousFee?: boolean;

  @ApiPropertyOptional({ enum: FeeType })
  @IsOptional()
  @IsEnum(FeeType)
  miscellaneousType?: FeeType;

  @ApiPropertyOptional({ example: 'Cleaning fee' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  miscellaneousDescription?: string;

  @ApiPropertyOptional({ enum: Frequency })
  @IsOptional()
  @IsEnum(Frequency)
  miscellaneousFrequency?: Frequency;

  @ApiPropertyOptional({ example: '50000' })
  @IsOptional()
  @IsNaira()
  miscellaneousFee?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  hasDamageFee?: boolean;

  @ApiPropertyOptional({ enum: DamageType })
  @IsOptional()
  @IsEnum(DamageType)
  damageType?: DamageType;

  @ApiPropertyOptional({ example: '100000' })
  @IsOptional()
  @IsNaira()
  damageFee?: string;

  @ApiPropertyOptional({ example: true })
  @IsOptional()
  @IsBoolean()
  damageRefundable?: boolean;

  @ApiPropertyOptional({ example: 'Security deposit' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  damageDescription?: string;

  @ApiPropertyOptional({ enum: CancellationPolicy })
  @IsOptional()
  @IsEnum(CancellationPolicy)
  cancellationPolicy?: CancellationPolicy;

  @ApiPropertyOptional({ enum: FeeType })
  @IsOptional()
  @IsEnum(FeeType)
  electricityType?: FeeType;

  @ApiPropertyOptional({ enum: Frequency })
  @IsOptional()
  @IsEnum(Frequency)
  electricityFrequency?: Frequency;

  @ApiPropertyOptional({ enum: CalculationType })
  @IsOptional()
  @IsEnum(CalculationType)
  electricityCalculation?: CalculationType;

  @ApiPropertyOptional({ example: '5000' })
  @IsOptional()
  @IsNaira()
  electricityFee?: string;

  @ApiPropertyOptional({ enum: FeeType })
  @IsOptional()
  @IsEnum(FeeType)
  waterType?: FeeType;

  @ApiPropertyOptional({ enum: Frequency })
  @IsOptional()
  @IsEnum(Frequency)
  waterFrequency?: Frequency;

  @ApiPropertyOptional({ enum: CalculationType })
  @IsOptional()
  @IsEnum(CalculationType)
  waterCalculation?: CalculationType;

  @ApiPropertyOptional({ example: '3000' })
  @IsOptional()
  @IsNaira()
  waterFee?: string;

  @ApiPropertyOptional({ enum: FeeType })
  @IsOptional()
  @IsEnum(FeeType)
  wasteDisposalType?: FeeType;

  @ApiPropertyOptional({ enum: Frequency })
  @IsOptional()
  @IsEnum(Frequency)
  wasteDisposalFrequency?: Frequency;

  @ApiPropertyOptional({ enum: CalculationType })
  @IsOptional()
  @IsEnum(CalculationType)
  wasteDisposalCalculation?: CalculationType;

  @ApiPropertyOptional({ example: '2000' })
  @IsOptional()
  @IsNaira()
  wasteDisposalFee?: string;

  @ApiPropertyOptional({ enum: FeeType })
  @IsOptional()
  @IsEnum(FeeType)
  internetType?: FeeType;

  @ApiPropertyOptional({ enum: Frequency })
  @IsOptional()
  @IsEnum(Frequency)
  internetFrequency?: Frequency;

  @ApiPropertyOptional({ enum: CalculationType })
  @IsOptional()
  @IsEnum(CalculationType)
  internetCalculation?: CalculationType;

  @ApiPropertyOptional({ example: '10000' })
  @IsOptional()
  @IsNaira()
  internetFee?: string;

  @ApiPropertyOptional({ type: [CreateCustomFeeDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MOST_FEES, { message: TOO_MANY_FEES })
  @ValidateNested({ each: true })
  @Type(() => CreateCustomFeeDto)
  customFees?: CreateCustomFeeDto[];
}

export class RentalConditionsResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  propertyId: string;

  // @ApiProperty()
  // price: string;

  @ApiProperty()
  hasMiscellaneousFee: boolean;

  @ApiProperty({ enum: FeeType, nullable: true })
  miscellaneousType: FeeType;

  @ApiProperty({ nullable: true })
  miscellaneousDescription: string;

  @ApiProperty({ enum: Frequency, nullable: true })
  miscellaneousFrequency: Frequency;

  @ApiProperty({ nullable: true })
  miscellaneousFee: string;

  @ApiProperty()
  hasDamageFee: boolean;

  @ApiProperty({ enum: DamageType, nullable: true })
  damageType: DamageType;

  @ApiProperty({ nullable: true })
  damageFee: string;

  @ApiProperty()
  damageRefundable: boolean;

  @ApiProperty({ nullable: true })
  damageDescription: string;

  @ApiProperty({ enum: CancellationPolicy })
  cancellationPolicy: CancellationPolicy;

  @ApiProperty({ enum: FeeType })
  electricityType: FeeType;

  @ApiProperty({ enum: Frequency, nullable: true })
  electricityFrequency: Frequency;

  @ApiProperty({ enum: CalculationType, nullable: true })
  electricityCalculation: CalculationType;

  @ApiProperty({ nullable: true })
  electricityFee: string;

  @ApiProperty({ enum: FeeType })
  waterType: FeeType;

  @ApiProperty({ enum: Frequency, nullable: true })
  waterFrequency: Frequency;

  @ApiProperty({ enum: CalculationType, nullable: true })
  waterCalculation: CalculationType;

  @ApiProperty({ nullable: true })
  waterFee: string;

  @ApiProperty({ enum: FeeType })
  wasteDisposalType: FeeType;

  @ApiProperty({ enum: Frequency, nullable: true })
  wasteDisposalFrequency: Frequency;

  @ApiProperty({ enum: CalculationType, nullable: true })
  wasteDisposalCalculation: CalculationType;

  @ApiProperty({ nullable: true })
  wasteDisposalFee: string;

  @ApiProperty({ enum: FeeType })
  internetType: FeeType;

  @ApiProperty({ enum: Frequency, nullable: true })
  internetFrequency: Frequency;

  @ApiProperty({ enum: CalculationType, nullable: true })
  internetCalculation: CalculationType;

  @ApiProperty({ nullable: true })
  internetFee: string;

  @ApiProperty({ type: [CustomFeeResponseDto] })
  customFees: CustomFeeResponseDto[];

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}
