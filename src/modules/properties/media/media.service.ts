// modules/properties/media/media.service.ts
import {
  Injectable,
  NotFoundException,
  ConflictException,
  BadRequestException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Media } from '@entities/property/media.entity';
import { Property } from '@entities/property/property.entity';
import { CreateMediaDto, UpdateMediaDto } from '@/common/dto/media.dto';

@Injectable()
export class MediaService {
  constructor(
    @InjectRepository(Media)
    private readonly mediaRepo: Repository<Media>,
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
  ) {}

  /**
   * Create media for a property
   */
  async create(propertyId: string, dto: CreateMediaDto) {
    // Check if property exists
    const property = await this.propertyRepo.findOne({
      where: { id: propertyId },
    });
    if (!property) {
      throw new NotFoundException(`Property with ID ${propertyId} not found`);
    }

    // Check if media already exists for this property
    const existingMedia = await this.findByPropertyId(propertyId);
    if (existingMedia) {
      throw new ConflictException(
        `Media already exists for property ${propertyId}. Use PUT to update instead.`,
      );
    }

    // Create new media
    const media = this.mediaRepo.create({
      ...dto,
      propertyId,
      property,
    });

    return this.mediaRepo.save(media);
  }

  /**
   * Find media by property ID (returns null if not found)
   */
  async findByPropertyId(propertyId: string) {
    const media = await this.mediaRepo.findOne({
      where: { propertyId },
      relations: ['property'],
    });

    // ✅ Return null instead of throwing error
    return media;
  }

  /**
   * Update media (create if doesn't exist)
   */
  async update(propertyId: string, dto: UpdateMediaDto) {
    let media = await this.findByPropertyId(propertyId);

    if (!media) {
      // Create new if doesn't exist
      const property = await this.propertyRepo.findOne({
        where: { id: propertyId },
      });
      if (!property) {
        throw new NotFoundException(`Property with ID ${propertyId} not found`);
      }

      media = this.mediaRepo.create({
        ...dto,
        propertyId,
        property,
      });
    } else {
      // Update existing
      Object.assign(media, dto);
    }

    return this.mediaRepo.save(media);
  }

  /**
   * Add image to media
   */
  async addImage(propertyId: string, imageUrl: string) {
    // Validate image URL
    if (!this.isValidUrl(imageUrl)) {
      throw new BadRequestException('Invalid image URL format');
    }

    let media = await this.findByPropertyId(propertyId);

    if (!media) {
      // Create new media with this image
      const property = await this.propertyRepo.findOne({
        where: { id: propertyId },
      });
      if (!property) {
        throw new NotFoundException(`Property with ID ${propertyId} not found`);
      }

      media = this.mediaRepo.create({
        propertyId,
        property,
        imageUrls: [imageUrl],
      });
    } else {
      // Add image to existing media (prevent duplicates)
      const imageUrls = media.imageUrls || [];
      if (!imageUrls.includes(imageUrl)) {
        media.imageUrls = [...imageUrls, imageUrl];
      }
    }

    return this.mediaRepo.save(media);
  }

  /**
   * Remove image from media
   */
  async removeImage(propertyId: string, imageUrl: string) {
    const media = await this.findByPropertyId(propertyId);

    if (!media) {
      throw new NotFoundException(
        `Media not found for property with ID ${propertyId}`,
      );
    }

    if (media.imageUrls && media.imageUrls.length > 0) {
      media.imageUrls = media.imageUrls.filter((url) => url !== imageUrl);
      await this.mediaRepo.save(media);
    }

    return { message: `Image removed successfully` };
  }

  /**
   * Add YouTube URL to media
   */
  async addYoutubeUrl(propertyId: string, youtubeUrl: string) {
    // Validate YouTube URL
    const validatedUrl = this.validateYoutubeUrl(youtubeUrl);

    let media = await this.findByPropertyId(propertyId);

    if (!media) {
      // Create new media with YouTube URL
      const property = await this.propertyRepo.findOne({
        where: { id: propertyId },
      });
      if (!property) {
        throw new NotFoundException(`Property with ID ${propertyId} not found`);
      }

      media = this.mediaRepo.create({
        propertyId,
        property,
        youtubeUrl: validatedUrl,
      });
    } else {
      // Update existing media
      media.youtubeUrl = validatedUrl;
    }

    return this.mediaRepo.save(media);
  }

  /**
   * Remove YouTube URL from media
   */
  async removeYoutubeUrl(propertyId: string) {
    const media = await this.findByPropertyId(propertyId);

    if (!media) {
      throw new NotFoundException(
        `Media not found for property with ID ${propertyId}`,
      );
    }

    media.youtubeUrl = "";
    await this.mediaRepo.save(media);
    return { message: 'YouTube URL removed successfully' };
  }

  /**
   * Add video URL to media
   */
  async addVideoUrl(propertyId: string, videoUrl: string) {
    // Validate video URL
    const validatedUrl = this.validateVideoUrl(videoUrl);

    let media = await this.findByPropertyId(propertyId);

    if (!media) {
      // Create new media with video URL
      const property = await this.propertyRepo.findOne({
        where: { id: propertyId },
      });
      if (!property) {
        throw new NotFoundException(`Property with ID ${propertyId} not found`);
      }

      media = this.mediaRepo.create({
        propertyId,
        property,
        videoUrl: validatedUrl,
      });
    } else {
      // Update existing media
      media.videoUrl = validatedUrl;
    }

    return this.mediaRepo.save(media);
  }

  /**
   * Remove video URL from media
   */
  async removeVideoUrl(propertyId: string) {
    const media = await this.findByPropertyId(propertyId);

    if (!media) {
      throw new NotFoundException(
        `Media not found for property with ID ${propertyId}`,
      );
    }

    media.videoUrl = "";
    await this.mediaRepo.save(media);
    return { message: 'Video URL removed successfully' };
  }

  /**
   * Delete all media
   */
  async delete(propertyId: string) {
    const media = await this.findByPropertyId(propertyId);

    if (!media) {
      throw new NotFoundException(
        `Media not found for property with ID ${propertyId}`,
      );
    }

    await this.mediaRepo.remove(media);
    return {
      message: `Media for property ${propertyId} deleted successfully`,
    };
  }

  /**
   * Check if media exists for a property
   */
  async exists(propertyId: string): Promise<boolean> {
    const count = await this.mediaRepo.count({
      where: { propertyId },
    });
    return count > 0;
  }

  /**
   * Get image count for a property
   */
  async getImageCount(propertyId: string): Promise<number> {
    const media = await this.findByPropertyId(propertyId);
    return media?.imageUrls?.length || 0;
  }

  /**
   * Get primary image (first image) for a property
   */
  async getPrimaryImage(propertyId: string): Promise<string | null> {
    const media = await this.findByPropertyId(propertyId);
    return media?.imageUrls?.[0] || null;
  }

  /**
   * Get all image URLs for a property
   */
  async getAllImages(propertyId: string): Promise<string[]> {
    const media = await this.findByPropertyId(propertyId);
    return media?.imageUrls || [];
  }

  /**
   * Validate YouTube URL
   */
  private validateYoutubeUrl(url: string): string {
    const youtubeRegex =
      /^(https?:\/\/)?(www\.)?(youtube\.com|youtu\.be)\/(watch\?v=)?([a-zA-Z0-9_-]{11})/;
    if (!youtubeRegex.test(url)) {
      throw new BadRequestException('Invalid YouTube URL format');
    }
    return url;
  }

  /**
   * Validate video URL
   */
  private validateVideoUrl(url: string): string {
    const urlRegex =
      /^(https?:\/\/)?([\da-z\.-]+)\.([a-z\.]{2,6})([\/\w \.-]*)*\/?$/;
    if (!urlRegex.test(url)) {
      throw new BadRequestException('Invalid video URL format');
    }
    return url;
  }

  /**
   * Validate general URL
   */
  private isValidUrl(url: string): boolean {
    try {
      new URL(url);
      return true;
    } catch {
      return false;
    }
  }
}
