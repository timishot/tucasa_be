import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsISO8601, IsIn, IsLatitude, IsLongitude, IsObject, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, MinLength, ValidateIf, ValidateNested } from 'class-validator';
import { CALLED, CANCEL_REASONS, DAY_PARTS, MISSED_REASONS, SHOWN_BY, type CancelReason, type DayPart, type MissedReason, type ShownBy } from '@entities/site-visit/site-visit.entity';
import { LIGHT, RAIN, type Light, type Rain } from '@/modules/living/living-rules';
import type { WeeklyTimes } from '@entities/staff/staff-member.entity';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Who will be at the home. */
export class WhoShowsDto {
  @IsIn(SHOWN_BY as unknown as string[])
  shownBy: ShownBy;

  @ValidateIf((o: WhoShowsDto) => o.shownBy === 'other')
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Add the name of the person showing the home' })
  @MaxLength(120)
  showerName?: string;

  @ValidateIf((o: WhoShowsDto) => o.shownBy === 'other')
  @Transform(({ value }) => (typeof value === 'string' ? value.replace(/[\s()-]/g, '') : value))
  @Matches(/^(\+234|234|0)[789]\d{9}$/, { message: 'Add a Nigerian phone number for them' })
  showerPhone?: string;
}

export class BookSiteVisitDto extends WhoShowsDto {
  @IsISO8601()
  startsAt: string;
}

export class SuggestSiteVisitDto extends WhoShowsDto {
  @Matches(DAY, { message: 'Pick a day' })
  day: string;

  @IsIn(DAY_PARTS as unknown as string[], { message: 'Pick a part of the day' })
  part: DayPart;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CancelSiteVisitDto {
  @IsOptional()
  @IsIn(CANCEL_REASONS as unknown as string[])
  reason?: CancelReason;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** A lead gives a visit a time and a person. */
export class PlaceVisitDto {
  @IsISO8601()
  startsAt: string;

  @IsUUID()
  staffId: string;
}

export class CallOffVisitDto {
  /** The landlord or agent reads this. */
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Say why' })
  @MaxLength(300)
  why: string;
}

export class BookForHomeDto extends PlaceVisitDto {
  @IsUUID()
  propertyId: string;
}

export class WhereDto {
  @IsOptional()
  @Type(() => Number)
  @IsLatitude()
  lat?: number;

  @IsOptional()
  @Type(() => Number)
  @IsLongitude()
  lng?: number;
}

export class MissedSiteVisitDto extends WhereDto {
  @IsIn(MISSED_REASONS as unknown as string[], { message: 'Pick what happened' })
  reason: MissedReason;

  @IsIn(CALLED as unknown as string[], { message: 'Say whether you called' })
  called: (typeof CALLED)[number];

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class CheckDto {
  @IsString()
  @MaxLength(20)
  key: string;

  @IsBoolean()
  ok: boolean;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(300)
  note?: string;
}

/** Null means there was no one to ask. */
export class NeighbourDto {
  @IsOptional()
  @IsIn(LIGHT)
  light: Light | null = null;

  @IsOptional()
  @IsIn(RAIN)
  rain: Rain | null = null;
}

/** Sent with photos, so the checks arrive as text. */
export class RecordVisitDto extends WhereDto {
  @Transform(({ value }) => {
    const list = typeof value === 'string' ? safeJson(value) : value;
    return Array.isArray(list) ? list.map((x) => Object.assign(new CheckDto(), x)) : list;
  })
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  checks: CheckDto[];

  @IsOptional()
  @Transform(({ value }) => {
    const said = typeof value === 'string' ? safeJson(value) : value;
    return said && typeof said === 'object' ? Object.assign(new NeighbourDto(), said) : said;
  })
  @ValidateNested()
  neighbour?: NeighbourDto;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  note?: string;
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

export class WeeklyTimesDto {
  /** {"1": ["10:00", "13:00"]}, 1 is Monday. */
  @IsObject()
  weeklyTimes: WeeklyTimes;
}

export class DayOffDto {
  @Matches(DAY, { message: 'Pick a day' })
  day: string;

  /** For a zone, or "all" for every zone. Leave out for one person. */
  @IsOptional()
  @IsString()
  @MaxLength(60)
  zoneId?: string;

  @IsOptional()
  @IsUUID()
  userId?: string;
}

export class AskForChangesDto {
  @Transform(trim)
  @IsString()
  @MinLength(10, { message: 'Say what should change' })
  @MaxLength(2000)
  text: string;

  @IsBoolean()
  needVisit: boolean;
}

export const TURN_DOWN_REASONS = ['no_match', 'no_way_in', 'not_safe', 'scam'] as const;

export class TurnDownHomeDto {
  @IsIn(TURN_DOWN_REASONS as unknown as string[], { message: 'Pick a reason' })
  reason: (typeof TURN_DOWN_REASONS)[number];

  @Transform(trim)
  @IsString()
  @MinLength(10, { message: 'Write a message to the landlord' })
  @MaxLength(2000)
  message: string;
}

/** `at` is the change staff looked at, so a newer one isn't answered unseen. */
export class SeenPhotosDto {
  @IsISO8601()
  at: string;
}

export class AnswerAddressDto extends SeenPhotosDto {
  @IsBoolean()
  yes: boolean;
}

export class AnswerPinDto {
  @IsBoolean()
  yes: boolean;
}

export class VisitIdDto {
  @IsIn(['passport', 'driver_license', 'national_id']) documentType: string;
}

export class VisitBankDto {
  @Matches(/^\d{10}$/, { message: 'An account number has 10 digits' }) accountNumber: string;
  @IsString() @Length(2, 20) bankCode: string;
}
