import { Transform } from 'class-transformer';
import { IsDateString, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength } from 'class-validator';
import { REPAIR_KINDS, REPAIR_REPLIES, type RepairKind, type RepairReply } from '@entities/repair/repair.entity';

const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class ReportRepairDto {
  @IsUUID()
  bookingId: string;

  @IsIn(REPAIR_KINDS)
  kind: RepairKind;

  @Trim()
  @IsString()
  @MinLength(3, { message: "Tell us what's wrong" })
  @MaxLength(2000)
  details: string;

  /** A word, not a boolean: in a form with photos everything arrives as text. */
  @IsIn(['urgent', 'not_urgent'])
  urgency: 'urgent' | 'not_urgent';
}

/** What changed, or what's still wrong. */
export class RepairNoteDto {
  @Trim()
  @IsString()
  @MinLength(3, { message: "Tell us what's wrong" })
  @MaxLength(2000)
  note: string;
}

export class RepairReplyDto {
  @IsIn(REPAIR_REPLIES)
  kind: RepairReply;

  /** With "fix": the day it will be fixed by, "2027-03-11". */
  @IsOptional()
  @Matches(DAY)
  fixBy?: string;

  /** With "visit": when they're coming. */
  @IsOptional()
  @IsDateString()
  comingAt?: string;

  /** Optional, except with "refuse", where it's the reason. */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(2000)
  message?: string;
}

export class RepairFixedDto {
  @Trim()
  @IsString()
  @MinLength(3, { message: 'Say what was done' })
  @MaxLength(2000)
  note: string;
}

export class RepairCallDto {
  @IsUUID()
  calledId: string;

  @Trim()
  @IsString()
  @MinLength(3, { message: 'Write down what they said' })
  @MaxLength(2000)
  note: string;

  @IsOptional()
  @Matches(DAY)
  fixBy?: string;
}
