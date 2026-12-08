// common/dto/landlord.dto.ts
import {
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  IsDate,
  IsNotEmpty,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  LandlordStatus,
  LandlordType,
} from '@entities/landlord/landlord.entity';
import { UserResponseDto } from './user.dto';
import { ManagementResponseDto } from '@/common/dto/management.dto';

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

  @ApiPropertyOptional({ example: '0' })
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
