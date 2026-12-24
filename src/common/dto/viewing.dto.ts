// common/dto/viewing.dto.ts
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { PASS_REASONS, UNDO_REASONS } from '@entities/booking/booking.entity';
import { ASKED_BY, type AskedBy } from '@entities/viewing/charge-report.entity';
import { HOST_ANSWERS, type HostAnswer } from '@entities/viewing/missed-visit.entity';
import { FlagStatus } from '@entities/viewing/viewing.entity';
import { ANY_FEE_KOBO } from '@/modules/viewings/viewing-rules';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export class UpdateViewingFeeDto {
  @ApiProperty({ enum: ANY_FEE_KOBO, description: 'Kobo. Which ones depend on the area.' })
  @IsIn(ANY_FEE_KOBO)
  feeKobo: number;
}

export class WeeklyHoursDto {
  @IsInt() @Min(0) @Max(6) day: number;
  @Matches(HHMM) from: string;
  @Matches(HHMM) to: string;
}

export class UpdateViewingScheduleDto {
  @ApiProperty({ type: [WeeklyHoursDto] })
  @IsArray() @ArrayMaxSize(21) @ValidateNested({ each: true }) @Type(() => WeeklyHoursDto)
  weeklyHours: WeeklyHoursDto[];

  @ApiProperty({ example: 60 }) @IsIn([30, 45, 60, 90, 120]) everyMinutes: number;
  @ApiProperty({ example: 1 }) @IsInt() @Min(1) @Max(10) perSlot: number;
  @ApiProperty({ example: 12 }) @IsInt() @Min(12) @Max(168) noticeHours: number;
  @ApiProperty({ example: 14 }) @IsInt() @Min(1) @Max(60) daysAhead: number;

  @ApiPropertyOptional({ example: ['2026-12-25'] })
  @IsOptional() @IsArray() @ArrayMaxSize(120) @Matches(/^\d{4}-\d{2}-\d{2}$/, { each: true })
  blockedDates?: string[];

  @ApiPropertyOptional({ example: { '2026-12-25': "I'm away" }, description: 'Why a day is blocked. Tenants never see it.' })
  @IsOptional() @IsObject()
  blockedWhy?: Record<string, string>;

  @ApiPropertyOptional({ description: 'Also use the weekly times (not the days away) for every other home this person shows' })
  @IsOptional() @IsBoolean()
  everyHome?: boolean;

  @ApiPropertyOptional({ description: "Booked inspections to cancel because they don't fit the new times" })
  @IsOptional() @IsArray() @ArrayMaxSize(100) @IsUUID('all', { each: true })
  cancel?: string[];
}

export const WHY_BLOCKED = ['Repairs', "I'm away", 'Personal use', 'Other'] as const;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class BlockDaysDto {
  @ApiProperty({ example: '2027-01-12' }) @Matches(DAY) from: string;
  @ApiProperty({ example: '2027-01-15' }) @Matches(DAY) to: string;
  @ApiPropertyOptional({ enum: WHY_BLOCKED }) @IsOptional() @IsIn(WHY_BLOCKED as unknown as string[]) why?: string;
}

export class BookViewingDto {
  @ApiProperty() @IsUUID() bookingId: string;
  @ApiProperty() @IsDateString() startsAt: string;
  @ApiPropertyOptional({ description: 'Anything the host should know' }) @IsOptional() @IsString() @MaxLength(300) note?: string;
}

/** After seeing the home, the tenant passes on it. */
export class NotForMeDto {
  @ApiPropertyOptional({ enum: PASS_REASONS }) @IsOptional() @IsIn(PASS_REASONS as unknown as string[]) reason?: string;
}

export class CheckInDto {
  @ApiProperty({ example: '7305' }) @Matches(/^\d{4}$/) code: string;
}

export class TenantAnswerDto {
  @ApiProperty() @IsBoolean() sawHome: boolean;
}

/** The tenant was marked as not coming. */
export class MissedVisitDto {
  @ApiProperty() @IsBoolean() wasThere: boolean;
}

/** The tenant says the landlord or agent never came. */
export class HostMissedDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) note?: string;
}

/** The landlord's or agent's side of it. */
export class HostAnswerDto {
  @ApiProperty({ enum: HOST_ANSWERS }) @IsIn(HOST_ANSWERS as unknown as string[]) answer: HostAnswer;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class DecideMissDto {
  @ApiProperty({ description: 'true: it stays a missed visit' }) @IsBoolean() keep: boolean;
}

export class PausedQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() hostUserId?: string;
}

export class PickTimeDto {
  @ApiProperty() @IsDateString() startsAt: string;
}

export class SuggestTimeDto extends PickTimeDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class ReportChargeDto {
  @ApiProperty({ enum: ASKED_BY }) @IsIn(ASKED_BY as unknown as string[]) askedBy: AskedBy;
  @ApiProperty({ example: 200000 }) @IsInt() @Min(100) @Max(1_000_000_000) amountKobo: number;
  @ApiProperty() @IsBoolean() paid: boolean;
  @ApiProperty() @IsString() @MinLength(5) @MaxLength(2000) details: string;
}

export class ReportDetailsDto {
  @ApiProperty() @IsString() @MinLength(3) @MaxLength(2000) text: string;
}

export const REPORT_STEPS = ['called', 'talked', 'confirm', 'not_confirmed'] as const;
export type ReportStep = (typeof REPORT_STEPS)[number];

export class ReportStepDto {
  @ApiProperty({ enum: REPORT_STEPS }) @IsIn(REPORT_STEPS as unknown as string[]) step: ReportStep;

  @ApiPropertyOptional({ description: 'Shown to the tenant with the decision' })
  @IsOptional() @IsString() @MaxLength(1000) answer?: string;
}

export class SettleMissedVisitDto {
  @ApiProperty({ description: 'true: the tenant was there and gets the fee back' }) @IsBoolean() refund: boolean;
}

export class HostCancelDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) reason?: string;
}

export class AdminFlagDecisionDto {
  @ApiProperty({ enum: ['take_down', 'restore', 'keep_down'] })
  @IsIn(['take_down', 'restore', 'keep_down'])
  action: 'take_down' | 'restore' | 'keep_down';

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) note?: string;
  /** Goes to the landlord and agent with the decision. */
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) message?: string;
}

export class FlagAnswerDto {
  @ApiProperty() @IsString() @MinLength(5) @MaxLength(2000) text: string;
}

export class AdminFlagQueryDto {
  @ApiPropertyOptional({ enum: FlagStatus }) @IsOptional() @IsEnum(FlagStatus) status?: FlagStatus;
}

export class UndoApprovalDto {
  @ApiProperty({ enum: UNDO_REASONS }) @IsIn(UNDO_REASONS as unknown as string[]) reason: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

/** Why staff let tenants book someone's visits again. Goes in the activity log. */
export class LiftPauseDto {
  @IsOptional() @IsString() @MaxLength(1000) why?: string;
}
