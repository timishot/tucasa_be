import { PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, IsBoolean, IsEmail, IsEnum, IsIn, IsInt, IsLatitude, IsLongitude, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { HOMES_RANGES } from '@entities/landlord/landlord.entity';
import { STATES } from '@/common/utils/states';
import { ListingType } from '@entities/property/property.entity';
import { PLACE_KINDS, TRAVEL_MODES, type PlaceKind, type TravelMode } from '@entities/search/saved-place.entity';
import { ALERT_TIMES, type AlertTime } from '@entities/search/saved-search.entity';

const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

export class SavePlaceDto {
  @IsIn(PLACE_KINDS, { message: 'Say what the place is.' })
  kind: PlaceKind;

  @Trim()
  @IsString()
  @Length(1, 120, { message: 'Give the place a name.' })
  name: string;

  @IsLatitude()
  latitude: number;

  @IsLongitude()
  longitude: number;

  @IsIn(TRAVEL_MODES, { message: 'Say how you usually get there.' })
  mode: TravelMode;
}
export class EditPlaceDto extends PartialType(SavePlaceDto) {}

/** How they hear about new homes. */
export class AlertsDto {
  @IsOptional()
  @IsIn(ALERT_TIMES)
  often?: AlertTime;

  @IsOptional()
  @IsBoolean()
  byApp?: boolean;

  @IsOptional()
  @IsBoolean()
  byEmail?: boolean;

  @IsOptional()
  @IsBoolean()
  bySms?: boolean;

  @IsOptional()
  @IsBoolean()
  paused?: boolean;
}

export class SaveSearchDto extends AlertsDto {
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(120)
  place?: string;

  @ValidateIf((s: SaveSearchDto) => s.latitude != null || s.longitude != null || s.travelMinutes != null)
  @IsLatitude()
  latitude?: number;

  @ValidateIf((s: SaveSearchDto) => s.latitude != null || s.longitude != null || s.travelMinutes != null)
  @IsLongitude()
  longitude?: number;

  @IsOptional()
  @IsEnum(ListingType)
  listingType?: ListingType;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000_000)
  maxPrice?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  minBeds?: number;

  @IsOptional()
  @IsBoolean()
  furnished?: boolean;

  @ValidateIf((s: SaveSearchDto) => s.travelMinutes != null)
  @IsIn(TRAVEL_MODES)
  travelMode?: TravelMode;

  @ValidateIf((s: SaveSearchDto) => s.travelMode != null)
  @IsInt()
  @Min(5)
  @Max(120)
  travelMinutes?: number;
}

export class AskForCityDto {
  @Trim()
  @IsString()
  @Length(2, 60, { message: 'Type the name of your city.' })
  @Matches(/^[\p{L}\s'-]+$/u, { message: 'Type the name of your city.' })
  city: string;

  /** Needed when they aren't logged in. */
  @IsOptional()
  @Trim()
  @IsEmail({}, { message: 'Type a real email address.' })
  @MaxLength(254)
  email?: string;
}

/** A landlord asking us to open where their homes are. */
export class AskForAreaDto {
  @IsIn(STATES, { message: 'Choose a state.' })
  state: string;

  @Trim()
  @IsString()
  @Length(2, 60, { message: 'Type the name of the city or town.' })
  @Matches(/^[\p{L}\s'-]+$/u, { message: 'Type the name of the city or town.' })
  city: string;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  places?: string;

  @IsIn(HOMES_RANGES, { message: 'Choose how many homes.' })
  homesRange: string;
}

/** What someone is looking for, as it arrives in an address. */
export class WantedDto {
  /** The place, as they typed it. Homes everywhere without one. */
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(120)
  q?: string;

  /** Where that place is, when Google Maps knows. Never where the person is. */
  @ValidateIf((s: WantedDto) => s.lat != null || s.lng != null)
  @Type(() => Number)
  @IsLatitude()
  lat?: number;

  @ValidateIf((s: WantedDto) => s.lat != null || s.lng != null)
  @Type(() => Number)
  @IsLongitude()
  lng?: number;

  @IsOptional()
  @IsEnum(ListingType)
  type?: ListingType;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000_000)
  maxPrice?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(20)
  minBeds?: number;

  // Read from the address itself: "false" would otherwise turn into true.
  @IsOptional()
  @Transform(({ obj }: { obj: Record<string, unknown> }) => ['1', 'true', true].includes(obj.furnished as string))
  @IsBoolean()
  furnished?: boolean;
}

export class FindHomesDto extends WantedDto {
  @IsOptional()
  @IsIn(['new', 'cheap', 'dear'])
  sort?: 'new' | 'cheap' | 'dear';

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  page: number = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(50)
  limit: number = 12;
}

export class HomePinsDto extends WantedDto {}

export class HomesByIdDto {
  /** "id,id,id" */
  @Transform(({ value }) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value))
  @ArrayMaxSize(50)
  @IsUUID(undefined, { each: true })
  ids: string[];
}

export class SuggestDto {
  @Trim()
  @IsString()
  @MaxLength(120)
  q: string;
}
