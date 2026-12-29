// common/dto/custom-fee.dto.ts
import {
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  IsNumber,
  IsNotEmpty,
  MaxLength,
  Min,
  Max,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  FeeType,
  Frequency,
  CalculationType,
} from '@entities/property/rental-conditions.entity';

/** Extra fees one home can have. They're all written into its agreement. */
export const MOST_FEES = 20;
export const TOO_MANY_FEES = `A home can have up to ${MOST_FEES} extra fees`;

export class CreateCustomFeeDto {
  @ApiProperty({
    example: 'Parking Fee',
    description: 'Name of the custom fee',
    maxLength: 100,
  })
  @IsNotEmpty()
  @IsString()
  @MaxLength(100, { message: 'Keep the name of a fee to 100 characters' })
  name: string;

  @ApiPropertyOptional({
    example: 'Monthly parking fee for one car',
    description: 'Description of the custom fee',
    maxLength: 500,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({
    example: 25000,
    description: 'Amount of the custom fee',
    minimum: 0,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  amount?: number;

  @ApiPropertyOptional({
    example: 'NGN',
    description: 'Currency code (e.g., NGN, USD, EUR)',
    maxLength: 3,
  })
  @IsOptional()
  @IsString()
  currency?: string;

  @ApiPropertyOptional({
    enum: Frequency,
    default: Frequency.MONTHLY,
    description: 'How often the fee is charged',
  })
  @IsOptional()
  @IsEnum(Frequency)
  frequency?: Frequency;

  @ApiPropertyOptional({
    enum: FeeType,
    default: FeeType.SEPARATE,
    description: 'Whether fee is included in rent or separate',
  })
  @IsOptional()
  @IsEnum(FeeType)
  type?: FeeType;

  @ApiPropertyOptional({
    enum: CalculationType,
    default: CalculationType.EXACT,
    description: 'How the fee is calculated (estimate or exact)',
  })
  @IsOptional()
  @IsEnum(CalculationType)
  calculation?: CalculationType;
}

export class UpdateCustomFeeDto {
  @ApiPropertyOptional({
    example: 'Parking Fee',
    description: 'Name of the custom fee',
    maxLength: 100,
  })
  @IsOptional()
  @IsString()
  @MaxLength(100, { message: 'Keep the name of a fee to 100 characters' })
  name?: string;

  @ApiPropertyOptional({
    example: 'Monthly parking fee for one car',
    description: 'Description of the custom fee',
    maxLength: 500,
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;

  @ApiPropertyOptional({
    example: 25000,
    description: 'Amount of the custom fee',
    minimum: 0,
  })
  @IsOptional()
  @IsNumber()
  @Min(0)
  amount?: number;

  @ApiPropertyOptional({
    example: 'NGN',
    description: 'Currency code (e.g., NGN, USD, EUR)',
    maxLength: 3,
  })
  @IsOptional()
  @IsString()
  currency?: string;

  @ApiPropertyOptional({
    enum: Frequency,
    description: 'How often the fee is charged',
  })
  @IsOptional()
  @IsEnum(Frequency)
  frequency?: Frequency;

  @ApiPropertyOptional({
    enum: FeeType,
    description: 'Whether fee is included in rent or separate',
  })
  @IsOptional()
  @IsEnum(FeeType)
  type?: FeeType;

  @ApiPropertyOptional({
    enum: CalculationType,
    description: 'How the fee is calculated (estimate or exact)',
  })
  @IsOptional()
  @IsEnum(CalculationType)
  calculation?: CalculationType;
}

export class CustomFeeResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  rentalConditionId: string;

  @ApiProperty()
  name: string;

  @ApiProperty({ nullable: true })
  description: string;

  @ApiProperty({ nullable: true })
  amount: number;

  @ApiProperty({ nullable: true })
  currency: string;

  @ApiProperty({ enum: Frequency })
  frequency: Frequency;

  @ApiProperty({ enum: FeeType })
  type: FeeType;

  @ApiProperty({ enum: CalculationType })
  calculation: CalculationType;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}

export class CustomFeeSummaryDto {
  @ApiProperty()
  totalAmount: number;

  @ApiProperty()
  feeCount: number;

  @ApiProperty({ type: [CustomFeeResponseDto] })
  fees: CustomFeeResponseDto[];

  @ApiProperty()
  groupedByType: Record<string, CustomFeeResponseDto[]>;
}
