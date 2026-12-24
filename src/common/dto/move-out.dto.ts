import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
const MAX_NAIRA = 100_000_000;

export class LeavingDto {
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'Pick your last day' })
  lastDay: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(1000)
  why?: string;
}

/** Sent as a form with photos, so everything arrives as text. */
export class HomeCheckDto {
  @IsIn(['fine', 'damage'], { message: 'Say how they left the home' })
  found: 'fine' | 'damage';

  @ValidateIf((d: HomeCheckDto) => d.found === 'damage')
  @Trim()
  @IsString()
  @MinLength(3, { message: "Say what's wrong" })
  @MaxLength(2000)
  damage?: string;

  /** Naira: what the landlord wants to keep, or what the agent thinks a repair costs. */
  @ValidateIf((d: HomeCheckDto) => d.found === 'damage')
  @Type(() => Number)
  @IsInt({ message: 'Type the amount in naira' })
  @Min(1, { message: 'Type the amount in naira' })
  @Max(MAX_NAIRA)
  amount?: number;
}

/** After the agent's report: 0 gives it all back. */
export class KeepDto {
  @IsInt({ message: 'Type the amount in naira' })
  @Min(0)
  @Max(MAX_NAIRA)
  amount: number;
}

export class SayWhyDto {
  @Trim()
  @IsString()
  @MinLength(3, { message: 'Tell us what happened' })
  @MaxLength(2000)
  text: string;
}

export class ReplyDto {
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(2000)
  text?: string;
}

export class DecideDto {
  /** Naira the landlord keeps. The rest goes back to the tenant. */
  @IsInt({ message: 'Type the amount in naira' })
  @Min(0)
  @Max(MAX_NAIRA)
  landlordKeeps: number;

  @Trim()
  @IsString()
  @MinLength(3, { message: 'Give both sides a reason' })
  @MaxLength(1000)
  why: string;
}
