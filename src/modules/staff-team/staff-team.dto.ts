import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsIn, IsInt, IsISO8601, IsObject, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { STAFF_ROLES, type StaffRole } from '@entities/staff/staff-member.entity';
import { STATES } from '@/common/utils/states';
import { FEE_CEILINGS } from './areas';

class SeatDto {
  @IsIn(STAFF_ROLES as unknown as string[]) role: StaffRole;
  /** Empty means every city. */
  @IsArray() @ArrayMaxSize(50) @IsString({ each: true }) zoneIds: string[];
  @IsOptional() @IsBoolean() cityLead?: boolean;
  @IsOptional() @IsBoolean() headOfOps?: boolean;
  /** Needed for Super admin, Finance and Head of ops: the second Super admin reads it. */
  @IsOptional() @IsString() @MaxLength(500) why?: string;
}

export class InviteStaffDto extends SeatDto {
  @IsString() @Length(2, 160) name: string;
  @IsEmail() @MaxLength(200) email: string;
}

export class EditStaffDto extends SeatDto {}

export class TurnOffDto {
  /** Needed for a Super admin: another one reads it before they approve. */
  @IsOptional() @IsString() @MaxLength(500) why?: string;
}

export class TurnOnDto {
  /** Needed for Super admin, Finance and Head of ops: another Super admin reads it before they approve. */
  @IsOptional() @IsString() @MaxLength(500) why?: string;
}

export class JoinStaffDto {
  @IsString() @Length(20, 100) token: string;
  @IsString() @Length(8, 128) password: string;
}

export class ActivityQueryDto {
  @IsOptional() @IsIn(['money', 'homes', 'people', 'staff']) group?: 'money' | 'homes' | 'people' | 'staff';
  @IsOptional() @IsUUID() staffId?: string;
  @IsOptional() @IsIn([...STAFF_ROLES, 'city_lead', 'head_of_ops']) role?: string;
  @IsOptional() @IsString() @MaxLength(60) zoneId?: string;
  @IsOptional() @IsISO8601({ strict: true }) from?: string;
  @IsOptional() @IsISO8601({ strict: true }) to?: string;
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}

class ZoneDto {
  /** Left out for a new one. */
  @IsOptional() @IsString() @MaxLength(60) id?: string;
  @IsString() @Length(2, 80) name: string;
  @IsString() @Length(2, 60) city: string;
  @IsArray() @ArrayMaxSize(80) @IsString({ each: true }) @Length(2, 60, { each: true }) places: string[];
  /** Takes homes in the state that no other zone names. */
  @IsBoolean() restOfState: boolean;
}

export class SaveZonesDto {
  @IsArray() @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => ZoneDto) zones: ZoneDto[];
}

export class OpenAreaDto {
  @IsString() @Length(2, 80) name: string;
  @IsIn(STATES as unknown as string[], { message: 'Pick a state' }) state: string;
  @IsArray() @ArrayMaxSize(80) @IsString({ each: true }) @Length(2, 60, { each: true }) places: string[];
}

export class EditAreaDto {
  @IsOptional() @IsArray() @ArrayMaxSize(80) @IsString({ each: true }) @Length(2, 60, { each: true }) places?: string[];
  @IsOptional() @IsIn(FEE_CEILINGS as unknown as number[], { message: 'Pick ₦5,000, ₦7,500 or ₦10,000' }) maxInspectionFee?: number;
  @IsOptional() @IsBoolean() paused?: boolean;
}

export class PutOffAreaDto {
  @IsString() @Length(2, 60) name: string;
}

export class NoticeSettingsDto {
  /** { payout_sent: { email: true, sms: false } } */
  @IsObject() messages: Record<string, Record<string, boolean>>;
}

export class MaintenanceDto {
  @IsBoolean() on: boolean;
}

export class SettlementDto {
  @IsString() @Length(2, 120) bankName: string;
  @Matches(/^\d{10}$/, { message: 'An account number has 10 digits' }) accountNumber: string;
  @IsString() @Length(2, 160) accountName: string;
  @IsString() @Length(3, 500) why: string;
}
