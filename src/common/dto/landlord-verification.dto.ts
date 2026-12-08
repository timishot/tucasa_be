// dtos/landlord/landlord-verification.dto.ts
import {
  IsEnum,
  IsOptional,
  IsString,

  IsUUID,
  IsDate,
  IsUrl,
} from 'class-validator';
import { VerificationStatus } from '@entities/landlord/landlord-verification.entity';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';


export class SubmitPhoneVerificationDto {
  /** Ignored: the number on the landlord profile is the one verified. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  phoneNumber?: string;

  @ApiProperty({ description: 'One-time code sent by SMS' })
  @IsString()
  code: string;
}

export class RequestPhoneVerificationDto {
  /** Ignored: the code goes to the number on the landlord profile. */
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  phoneNumber?: string;
}

export class SubmitIdentityVerificationDto {
  @ApiPropertyOptional()
  @IsEnum(['passport', 'driver_license', 'national_id'])
  documentType: string;

  @ApiPropertyOptional()
  @IsUrl()
  documentUrl: string;
}

export class RejectIdentityVerificationDto {
  @ApiPropertyOptional()
  @IsString()
  reason: string;
}

export class UpdateVerificationDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsEnum(VerificationStatus)
  phoneVerificationStatus?: VerificationStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEnum(VerificationStatus)
  identityVerificationStatus?: VerificationStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  rejectionReason?: string;
}

export class VerificationResponseDto {
  id: string;
  landlordId: string;
  phoneVerificationStatus: VerificationStatus;
  phoneVerifiedAt: Date;
  identityVerificationStatus: VerificationStatus;
  identityDocumentType: string;
  identityDocumentUrl: string;
  identityVerifiedAt: Date;
  rejectionReason: string;
  createdAt: Date;
  updatedAt: Date;
}
