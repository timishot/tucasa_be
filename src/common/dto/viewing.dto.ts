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
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { UNDO_REASONS } from '@entities/booking/booking.entity';
import { FlagStatus } from '@entities/viewing/viewing.entity';
import { FEE_CHOICES_KOBO } from '@/modules/viewings/viewing-rules';

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

export class UpdateViewingFeeDto {
  @ApiProperty({ enum: FEE_CHOICES_KOBO, description: 'Kobo: 0, 200000, 300000 or 500000' })
  @IsIn(FEE_CHOICES_KOBO as unknown as number[])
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
}

export class BookViewingDto {
  @ApiProperty() @IsUUID() bookingId: string;
  @ApiProperty() @IsDateString() startsAt: string;
}

export class CheckInDto {
  @ApiProperty({ example: '7305' }) @Matches(/^\d{4}$/) code: string;
}

export class TenantAnswerDto {
  @ApiProperty() @IsBoolean() sawHome: boolean;
}

export class ReportChargeDto {
  @ApiProperty() @IsString() @MaxLength(1000) note: string;
}

export class HostCancelDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200) reason?: string;
}

export class AdminFlagDecisionDto {
  @ApiProperty({ enum: ['take_down', 'restore', 'keep_down'] })
  @IsIn(['take_down', 'restore', 'keep_down'])
  action: 'take_down' | 'restore' | 'keep_down';

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000) note?: string;
}

export class AdminFlagQueryDto {
  @ApiPropertyOptional({ enum: FlagStatus }) @IsOptional() @IsEnum(FlagStatus) status?: FlagStatus;
}

export class UndoApprovalDto {
  @ApiProperty({ enum: UNDO_REASONS }) @IsIn(UNDO_REASONS as unknown as string[]) reason: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000) note?: string;
}
