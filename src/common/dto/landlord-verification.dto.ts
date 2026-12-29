// dtos/landlord/landlord-verification.dto.ts
import {
  IsBoolean,
  IsEnum,
  MaxLength,
  IsOptional,
  IsString,

  IsUUID,
  IsDate,
} from 'class-validator';
import { VerificationStatus } from '@entities/landlord/landlord-verification.entity';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';


export class SubmitIdentityVerificationDto {
  @ApiPropertyOptional()
  @IsEnum(['passport', 'driver_license', 'national_id'])
  documentType: string;
}

export class DecideCertificateDto {
  @IsBoolean()
  yes: boolean;

  /** What they need to put right. */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;

  /** `certificate.seen` from the page they looked at. Needed to say yes. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  seen?: string;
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
