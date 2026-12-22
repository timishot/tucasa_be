import { PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ItemCategory, ItemCondition } from '@entities/marketplace/market-item.entity';

export const MARKET_CITIES = ['Lagos', 'Akure', 'Osogbo', 'Ile-Ife', 'Ogbomosho'] as const;
export const MAX_PHOTOS = 6;
const MAX_PRICE = 50_000_000;

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);
/** "a,b", ["a", "b"] or "a" → ["a", "b"]. */
const list = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.split(',').filter(Boolean) : value);

export class CreateItemDto {
  @Transform(trim)
  @IsString()
  @Length(3, 100)
  title: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(1000)
  description?: string | null;

  @IsEnum(ItemCategory)
  category: ItemCategory;

  @IsEnum(ItemCondition)
  condition: ItemCondition;

  @IsInt()
  @Min(100)
  @Max(MAX_PRICE)
  price: number;

  @IsOptional()
  @IsInt()
  @Min(1980)
  @Max(2100)
  boughtYear?: number | null;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(60)
  size?: string | null;

  // Read from the raw body: implicit conversion would turn the text "false" into true.
  @Transform(({ obj, key }) => obj[key])
  @IsBoolean()
  canDeliver: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_PRICE)
  deliveryFee?: number | null;

  @Transform(trim)
  @IsString()
  @Length(2, 60)
  area: string;

  @IsIn(MARKET_CITIES)
  city: string;

  @IsArray()
  @ArrayMinSize(1, { message: 'Add at least one photo.' })
  @ArrayMaxSize(MAX_PHOTOS, { message: `Add up to ${MAX_PHOTOS} photos.` })
  @IsString({ each: true })
  photos: string[];
}

export class UpdateItemDto extends PartialType(CreateItemDto) {}

export class ReserveItemDto {
  @IsUUID()
  buyerId: string;

  @IsInt()
  @Min(100)
  @Max(MAX_PRICE)
  agreedPrice: number;

  @IsDateString()
  meetAt: string;

  @Transform(trim)
  @IsString()
  @Length(3, 120)
  meetPlace: string;
}

export const ITEM_SORTS = ['newest', 'price_low', 'price_high'] as const;

export class BrowseItemsDto {
  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(80)
  q?: string;

  @IsOptional()
  @IsEnum(ItemCategory)
  category?: ItemCategory;

  /** One or more, separated by commas. */
  @IsOptional()
  @Transform(list)
  @IsEnum(ItemCondition, { each: true })
  condition?: ItemCondition[];

  @IsOptional()
  @IsInt()
  @Min(0)
  minPrice?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  maxPrice?: number;

  /** Only items the seller can deliver. */
  @IsOptional()
  @Transform(({ obj, key }) => obj[key] === 'true' || obj[key] === '1')
  @IsBoolean()
  delivery?: boolean;

  @IsOptional()
  @IsIn(MARKET_CITIES)
  city?: string;

  @IsOptional()
  @IsIn(ITEM_SORTS)
  sort?: (typeof ITEM_SORTS)[number];

  @IsOptional()
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(48)
  limit?: number;
}
