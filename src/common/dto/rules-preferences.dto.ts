// common/dto/rules-preferences.dto.ts
import {
  IsArray,
  IsIn,
  IsUrl,
  MaxLength,
  IsEnum,
  IsOptional,
  IsBoolean,
  IsString,
  IsNumber,
  IsUUID,
  Min,
  Max,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  GenderPreference,
  TenantType,
  YesNo,
  YesNoNegotiable,
  SmokingOption,
} from '@entities/property/rules-preferences.entity';

/** The documents a landlord can ask for. */
export const DOCUMENTS = ['proofOfIdentity', 'proofOfOccupation', 'proofOfIncome', 'proofOfEnrollment', 'guarantorForm', 'previousLandlordReference', 'creditCheck', 'backgroundCheck'] as const;

export class CreateRulesPreferencesDto {
  // Tenant Preferences
  @ApiPropertyOptional({
    enum: GenderPreference,
    default: GenderPreference.ANY,
  })
  @IsOptional()
  @IsEnum(GenderPreference)
  preferredGender?: GenderPreference;

  @ApiPropertyOptional({ example: 18, minimum: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  minAge?: number;

  @ApiPropertyOptional({ example: 100, minimum: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  maxAge?: number;

  @ApiPropertyOptional({ enum: TenantType, default: TenantType.ANY })
  @IsOptional()
  @IsEnum(TenantType)
  tenantType?: TenantType;

  // Rules
  @ApiPropertyOptional({ enum: YesNo, default: YesNo.YES })
  @IsOptional()
  @IsEnum(YesNo)
  couplesAllowed?: YesNo;

  @ApiPropertyOptional({ enum: YesNo, default: YesNo.YES })
  @IsOptional()
  @IsEnum(YesNo)
  addressRegistration?: YesNo;

  @ApiPropertyOptional({
    enum: YesNoNegotiable,
    default: YesNoNegotiable.NEGOTIABLE,
  })
  @IsOptional()
  @IsEnum(YesNoNegotiable)
  petsAllowed?: YesNoNegotiable;

  @ApiPropertyOptional({ enum: YesNoNegotiable, default: YesNoNegotiable.NO })
  @IsOptional()
  @IsEnum(YesNoNegotiable)
  musicalInstruments?: YesNoNegotiable;

  @ApiPropertyOptional({
    enum: SmokingOption,
    default: SmokingOption.OUTSIDE_ONLY,
  })
  @IsOptional()
  @IsEnum(SmokingOption)
  smokingAllowed?: SmokingOption;

  // Required Documents
  @ApiPropertyOptional({ example: true, default: true })
  @IsOptional()
  @IsBoolean()
  proofOfIdentity?: boolean;

  @ApiPropertyOptional({ example: false, default: false })
  @IsOptional()
  @IsBoolean()
  proofOfOccupation?: boolean;

  @ApiPropertyOptional({ example: false, default: false })
  @IsOptional()
  @IsBoolean()
  proofOfIncome?: boolean;

  @ApiPropertyOptional({ example: false, default: false })
  @IsOptional()
  @IsBoolean()
  proofOfEnrollment?: boolean;

  @ApiPropertyOptional({ example: false, default: false })
  @IsOptional()
  @IsBoolean()
  guarantorForm?: boolean;

  @ApiPropertyOptional({ example: false, default: false })
  @IsOptional()
  @IsBoolean()
  previousLandlordReference?: boolean;

  @ApiPropertyOptional({ example: false, default: false })
  @IsOptional()
  @IsBoolean()
  creditCheck?: boolean;

  @ApiPropertyOptional({ example: false, default: false })
  @IsOptional()
  @IsBoolean()
  backgroundCheck?: boolean;

  @ApiPropertyOptional({ example: 'No parties after 10 PM' })
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  additionalRules?: string;

  @IsOptional()
  @IsArray()
  @IsEnum(TenantType, { each: true })
  tenantTypes?: TenantType[];

  @IsOptional()
  @IsArray()
  @IsIn(DOCUMENTS as unknown as string[], { each: true })
  optionalDocuments?: string[];

  @IsOptional()
  @IsUrl({ require_tld: false })
  guarantorFormUrl?: string | null;

  @IsOptional()
  @IsUrl({ require_tld: false })
  rulesFileUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  rulesFileName?: string | null;
}

export class UpdateRulesPreferencesDto {
  @ApiPropertyOptional({ enum: GenderPreference })
  @IsOptional()
  @IsEnum(GenderPreference)
  preferredGender?: GenderPreference;

  @ApiPropertyOptional({ example: 18 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  minAge?: number;

  @ApiPropertyOptional({ example: 100 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  maxAge?: number;

  @ApiPropertyOptional({ enum: TenantType })
  @IsOptional()
  @IsEnum(TenantType)
  tenantType?: TenantType;

  @ApiPropertyOptional({ enum: YesNo })
  @IsOptional()
  @IsEnum(YesNo)
  couplesAllowed?: YesNo;

  @ApiPropertyOptional({ enum: YesNo })
  @IsOptional()
  @IsEnum(YesNo)
  addressRegistration?: YesNo;

  @ApiPropertyOptional({ enum: YesNoNegotiable })
  @IsOptional()
  @IsEnum(YesNoNegotiable)
  petsAllowed?: YesNoNegotiable;

  @ApiPropertyOptional({ enum: YesNoNegotiable })
  @IsOptional()
  @IsEnum(YesNoNegotiable)
  musicalInstruments?: YesNoNegotiable;

  @ApiPropertyOptional({ enum: SmokingOption })
  @IsOptional()
  @IsEnum(SmokingOption)
  smokingAllowed?: SmokingOption;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  proofOfIdentity?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  proofOfOccupation?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  proofOfIncome?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  proofOfEnrollment?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  guarantorForm?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  previousLandlordReference?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  creditCheck?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  backgroundCheck?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  additionalRules?: string;

  @IsOptional()
  @IsArray()
  @IsEnum(TenantType, { each: true })
  tenantTypes?: TenantType[];

  @IsOptional()
  @IsArray()
  @IsIn(DOCUMENTS as unknown as string[], { each: true })
  optionalDocuments?: string[];

  @IsOptional()
  @IsUrl({ require_tld: false })
  guarantorFormUrl?: string | null;

  @IsOptional()
  @IsUrl({ require_tld: false })
  rulesFileUrl?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  rulesFileName?: string | null;
}

export class RulesPreferencesResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  propertyId: string;

  @ApiProperty({ enum: GenderPreference })
  preferredGender: GenderPreference;

  @ApiProperty({ nullable: true })
  minAge: number;

  @ApiProperty({ nullable: true })
  maxAge: number;

  @ApiProperty({ enum: TenantType })
  tenantType: TenantType;

  @ApiProperty({ enum: YesNo })
  couplesAllowed: YesNo;

  @ApiProperty({ enum: YesNo })
  addressRegistration: YesNo;

  @ApiProperty({ enum: YesNoNegotiable })
  petsAllowed: YesNoNegotiable;

  @ApiProperty({ enum: YesNoNegotiable })
  musicalInstruments: YesNoNegotiable;

  @ApiProperty({ enum: SmokingOption })
  smokingAllowed: SmokingOption;

  @ApiProperty()
  proofOfIdentity: boolean;

  @ApiProperty()
  proofOfOccupation: boolean;

  @ApiProperty()
  proofOfIncome: boolean;

  @ApiProperty()
  proofOfEnrollment: boolean;

  @ApiProperty()
  guarantorForm: boolean;

  @ApiProperty()
  previousLandlordReference: boolean;

  @ApiProperty()
  creditCheck: boolean;

  @ApiProperty()
  backgroundCheck: boolean;

  @ApiProperty({ nullable: true })
  additionalRules: string;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}
