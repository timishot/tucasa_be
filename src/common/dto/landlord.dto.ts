// common/dto/landlord.dto.ts
import {
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  IsDate,
  IsNotEmpty,
  ArrayMaxSize,
  IsArray,
  IsDefined,
  IsIn,
  Length,
  Matches,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { CAC_NUMBER, cacNumber } from '@/common/utils/cac';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  BUSINESS_ROLES,
  type BusinessRole,
  HOMES_RANGES,
  LandlordStatus,
  LandlordType,
} from '@entities/landlord/landlord.entity';
import { UserResponseDto } from './user.dto';
import { ManagementResponseDto } from '@/common/dto/management.dto';

const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

/** An agency's details, as on its CAC certificate. */
export class BusinessDto {
  @Trim()
  @IsString()
  @Length(2, 120, { message: 'Enter the name on your CAC certificate.' })
  businessName: string;

  /** Kept as "RC 1234567". */
  @Transform(({ value }) => (typeof value === 'string' ? cacNumber(value) ?? value : value))
  @Matches(CAC_NUMBER, { message: 'Enter your RC or BN number, like RC 1234567.' })
  cacNumber: string;

  @IsIn(BUSINESS_ROLES, { message: 'Choose your role.' })
  businessRole: BusinessRole;

  @Trim()
  @IsString()
  @Length(5, 200, { message: 'Enter the street, town and state.' })
  officeAddress: string;
}

export class CreateLandlordDto {
  @ApiProperty({
    example: '123e4567-e89b-12d3-a456-426614174000',
    description: 'User ID',
  })
  @IsUUID()
  @IsNotEmpty()
  userId: string;

  @ApiPropertyOptional({ enum: LandlordType, default: LandlordType.PRIVATE })
  @IsOptional()
  @IsEnum(LandlordType)
  type?: LandlordType;

  @ValidateIf((d: CreateLandlordDto) => d.type === LandlordType.AGENCY)
  @ValidateNested()
  @Type(() => BusinessDto)
  @IsDefined({ message: 'Add your business details.' })
  business?: BusinessDto;

  @IsIn(HOMES_RANGES, { message: 'Choose how many homes.' })
  homesRange: string;

  /** Open areas, by id. */
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  areas: string[];
}

export class UpdateLandlordDto {
  @ApiPropertyOptional({ enum: LandlordStatus })
  @IsOptional()
  @IsEnum(LandlordStatus)
  status?: LandlordStatus;

  @ApiPropertyOptional({ enum: LandlordType })
  @IsOptional()
  @IsEnum(LandlordType)
  type?: LandlordType;

  @ApiPropertyOptional({ example: '5' })
  @IsOptional()
  @IsString()
  totalProperties?: string;

  @ApiPropertyOptional({ example: 'Nigeria' })
  @IsOptional()
  @IsString()
  country?: string;

  @ApiPropertyOptional({ example: '+2348012345678' })
  @IsOptional()
  @IsString()
  phoneNumber?: string;

  @IsOptional()
  @IsDate()
  verifiedAt?: Date;

  @IsOptional()
  @IsUUID()
  verifiedBy?: string;
}

export class LandlordResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  userId: string;

  @ApiProperty({ enum: LandlordStatus })
  status: LandlordStatus;

  @ApiProperty({ enum: LandlordType, nullable: true })
  type: LandlordType;

  @ApiProperty()
  totalProperties: string;

  @ApiProperty({ nullable: true })
  country: string;

  @ApiProperty({ nullable: true })
  phoneNumber: string;

  @ApiProperty({ nullable: true })
  verifiedAt: Date;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;

  @ApiProperty({ type: UserResponseDto, nullable: true })
  user?: UserResponseDto;

  @ApiPropertyOptional({ type: ManagementResponseDto, nullable: true })
  management?: ManagementResponseDto;
}
