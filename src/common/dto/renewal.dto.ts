import { Transform, Type } from 'class-transformer';
import { Equals, IsBoolean, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';
import { NOT_RENEWING, type NotRenewingWhy } from '@entities/renewal/renewal.entity';

const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
const Rent = () => (target: object, key: string) => {
  Type(() => Number)(target, key);
  IsInt({ message: 'Give the rent in whole naira' })(target, key);
  Min(1000, { message: 'That rent looks too low' })(target, key);
  // The most the price column holds.
  Max(99_999_999, { message: 'That rent looks too high' })(target, key);
};

export class OfferYearDto {
  @Rent()
  rent: number;

  /** Needed when the rent changes. */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  reason?: string;
}

export class NotRenewingDto {
  @IsIn(NOT_RENEWING)
  why: NotRenewingWhy;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class AskPriceDto {
  @Rent()
  rent: number;

  @Trim()
  @IsString()
  @MinLength(3, { message: 'Say why, so they can decide' })
  @MaxLength(1000)
  note: string;
}

export class AnswerPriceDto {
  @IsBoolean()
  accept: boolean;
}

export class PayRenewalDto {
  @Equals(true, { message: 'Tick the box to agree before you pay' })
  agreed: boolean;
}
