import { Transform } from 'class-transformer';
import { OmitType } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsNumber, IsOptional, IsString, Max, MaxLength, Min, MinLength } from 'class-validator';

import { CreatePropertyDto } from './property.dto';
import { WhoShowsDto } from './site-visit.dto';
import { ANY_FEE_KOBO } from '@/modules/viewings/viewing-rules';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
export const SENT_BACK_ABOUT = ['rent', 'photos', 'details'] as const;

/** The landlord sends an agent's listing back. */
export class SendBackDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @IsIn(SENT_BACK_ABOUT as unknown as string[], { each: true })
  about?: string[];

  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Say what to change' })
  @MaxLength(1000)
  note: string;
}

export class DontListDto {
  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Say why' })
  @MaxLength(1000)
  note: string;
}

/** What an agent wants to change on a home that is already live. */
export class AgentChangeDto {
  @IsOptional()
  @IsNumber()
  @Min(1000)
  @Max(1_000_000_000)
  price?: number;

  /** Free, ₦2,000, ₦3,000 or ₦5,000. */
  @IsOptional()
  @IsIn(ANY_FEE_KOBO, { message: 'Pick one of the fees on the list' })
  feeKobo?: number;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(20, { message: 'Write at least a sentence about the home' })
  @MaxLength(3000)
  description?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class DuplicateDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  title?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  flat?: string;
}

export class AnswerChangeDto {
  @IsBoolean()
  yes: boolean;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class AnswerListingAskDto {
  @IsBoolean()
  yes: boolean;

  /** "I check it first". Leave out for yes. */
  @IsOptional()
  @IsBoolean()
  checksListings?: boolean;
}

/** The same first step a landlord fills in, without saying whose it is. */
export class StartHomeDto extends OmitType(CreatePropertyDto, ['landlordId'] as const) {}

/** "List it for me": enough for someone from TuCasa to come and fill in the rest. */
export class ListForMeDto extends WhoShowsDto {
  @IsIn(['landlord', 'other'])
  declare shownBy: 'landlord' | 'other';

  /** Only used while their ID isn't checked. */
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Add your name' })
  @MaxLength(120)
  name?: string;

  @Transform(trim)
  @IsString()
  @MinLength(3, { message: 'Add the street and house number' })
  @MaxLength(200)
  address: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(120)
  lga?: string;

  @Transform(trim)
  @IsString()
  @MinLength(2, { message: 'Add the city' })
  @MaxLength(60)
  state: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** What the landlord wants changed before they say yes. */
export class ChangeBeforeYesDto {
  @Transform(trim)
  @IsString()
  @MinLength(5, { message: 'Say what to change' })
  @MaxLength(1000)
  note: string;
}
