import { IsEnum, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IDENTITY_DOCUMENTS,
  IDENTITY_REASONS,
  IDENTITY_SIDES,
  IdentityCheckStatus,
  type IdentityDocument,
  type IdentityReason,
  type IdentitySide,
} from '@entities/auth/identity-check.entity';

export class UploadIdentityFileDto {
  @ApiProperty({ enum: IDENTITY_DOCUMENTS })
  @IsIn(IDENTITY_DOCUMENTS)
  documentType: IdentityDocument;

  @ApiPropertyOptional({ enum: IDENTITY_SIDES })
  @IsOptional()
  @IsIn(IDENTITY_SIDES)
  side?: IdentitySide;
}

export class RejectIdentityCheckDto {
  @ApiProperty({ enum: IDENTITY_REASONS })
  @IsIn(IDENTITY_REASONS)
  code: IdentityReason;

  /** The name on the ID, when it doesn't match the account. */
  @ApiPropertyOptional()
  @ValidateIf((o: RejectIdentityCheckDto) => o.code === 'name_mismatch')
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  nameOnId?: string;

  /** The reason in the checker's own words. */
  @ApiPropertyOptional()
  @ValidateIf((o: RejectIdentityCheckDto) => o.code === 'other')
  @IsString()
  @MinLength(5)
  @MaxLength(300)
  note?: string;
}

export class ListIdentityChecksDto {
  @ApiPropertyOptional({ enum: IdentityCheckStatus })
  @IsOptional()
  @IsEnum(IdentityCheckStatus)
  status?: IdentityCheckStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
