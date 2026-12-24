import { Transform } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUrl, Length, Max, MaxLength, Min } from 'class-validator';

export const ROOM_KINDS = ['bedroom', 'living', 'kitchen', 'bathroom', 'toilet', 'other'] as const;
export type RoomKind = (typeof ROOM_KINDS)[number];

/** One room or space of a home. */
export class RoomDto {
  @IsString()
  @Length(1, 40)
  id: string;

  @IsIn(ROOM_KINDS as unknown as string[])
  kind: RoomKind;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 40, { message: 'Name each room in up to 40 characters' })
  name: string;

  /** How many of these there are, for bathrooms and toilets. */
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  count?: number | null;

  /** In square metres. */
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(2000)
  size?: number | null;

  @IsIn(['private', 'shared'])
  access: 'private' | 'shared';

  /** Everyone who uses it, this tenant included. */
  @IsOptional()
  @IsInt()
  @Min(2)
  @Max(30)
  people?: number | null;

  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  features: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(6, { message: 'Add up to 6 photos to a room' })
  @IsUrl({ require_tld: false }, { each: true })
  photos?: string[];
}
