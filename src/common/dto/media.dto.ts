// common/dto/media.dto.ts
import {
  IsOptional,
  IsArray,
  IsString,
  IsUrl,
  IsUUID,
  IsNotEmpty,
  ArrayMaxSize,
  ArrayMinSize,
  Length,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class Photo360Dto {
  @ApiProperty({ example: 'https://example.com/living-room-360.jpg' })
  @IsUrl()
  url: string;

  @ApiProperty({ example: 'Living room', description: 'The room it shows' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 40, { message: 'Name the room in up to 40 characters' })
  room: string;
}

/** The parts of a home tour beside photos and video. */
class HomeTourDto {
  @ApiPropertyOptional({ type: [Photo360Dto], description: '360° photos, one per room' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12, { message: 'Add up to 12 360° photos' })
  @ValidateNested({ each: true })
  @Type(() => Photo360Dto)
  photos360?: Photo360Dto[];

  @ApiPropertyOptional({ nullable: true, description: 'A drawing or photo of the layout. Null removes it.' })
  @IsOptional()
  @IsUrl()
  floorPlanUrl?: string | null;
}

export class CreateMediaDto extends HomeTourDto {
  @ApiPropertyOptional({
    type: [String],
    example: [
      'https://example.com/image1.jpg',
      'https://example.com/image2.jpg',
    ],
    description: 'Array of image URLs',
  })
  @IsOptional()
  @IsArray()
  @IsUrl({}, { each: true })
  @ArrayMaxSize(20, { message: 'Maximum 20 images allowed' })
  imageUrls?: string[];

  @ApiPropertyOptional({
    example: 'https://example.com/video.mp4',
    description: 'Video URL',
  })
  @IsOptional()
  @IsUrl()
  videoUrl?: string;

  @ApiPropertyOptional({
    example: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    description: 'YouTube video URL',
  })
  @IsOptional()
  @IsUrl()
  youtubeUrl?: string;
}

export class UpdateMediaDto extends HomeTourDto {
  @ApiPropertyOptional({
    type: [String],
    example: [
      'https://example.com/image1.jpg',
      'https://example.com/image2.jpg',
    ],
  })
  @IsOptional()
  @IsArray()
  @IsUrl({}, { each: true })
  @ArrayMaxSize(20, { message: 'Maximum 20 images allowed' })
  imageUrls?: string[];

  @ApiPropertyOptional({ example: 'https://example.com/video.mp4' })
  @IsOptional()
  @IsUrl()
  videoUrl?: string;

  @ApiPropertyOptional({
    example: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
  })
  @IsOptional()
  @IsUrl()
  youtubeUrl?: string;
}

export class AddImageDto {
  @ApiProperty({
    example: 'https://example.com/new-image.jpg',
    description: 'Image URL to add',
  })
  @IsNotEmpty()
  @IsUrl()
  imageUrl: string;
}

export class RemoveImageDto {
  @ApiProperty({
    example: 'https://example.com/image-to-remove.jpg',
    description: 'Image URL to remove',
  })
  @IsNotEmpty()
  @IsUrl()
  imageUrl: string;
}

export class AddYoutubeUrlDto {
  @ApiProperty({
    example: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    description: 'YouTube video URL to add',
  })
  @IsNotEmpty()
  @IsUrl()
  youtubeUrl: string;
}

export class AddVideoUrlDto {
  @ApiProperty({
    example: 'https://example.com/video.mp4',
    description: 'Video URL to add',
  })
  @IsNotEmpty()
  @IsUrl()
  videoUrl: string;
}

export class MediaResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  propertyId: string;

  @ApiProperty({ type: [String], nullable: true })
  imageUrls: string[];

  @ApiProperty({ nullable: true })
  videoUrl: string;

  @ApiProperty({ nullable: true })
  youtubeUrl: string;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}

export class ImageUploadResponseDto {
  @ApiProperty()
  success: boolean;

  @ApiProperty()
  message: string;

  @ApiProperty({ type: MediaResponseDto, nullable: true })
  media?: MediaResponseDto;

  @ApiProperty({ type: [String], nullable: true })
  uploadedUrls?: string[];
}
