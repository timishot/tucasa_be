// modules/properties/media/media.controller.ts
import { StaffCan } from '@/modules/staff/staff-can';
import { SeesHomeGuard } from '@/common/guards/sees-home.guard';
import { HomePartAnswers } from '@/common/interceptors/home-answers.interceptor';
import { HomeEdits } from '../home-edits';
import {
  UseGuards,
  UseInterceptors,
  Body,
  Controller,
  Get,
  Post,
  Param,
  Put,
  Delete,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ApiOperation, ApiTags, ApiResponse, ApiBody } from '@nestjs/swagger';
import { MediaService } from './media.service';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { OwnsProperty } from '@/common/guards/property-owner.guard';
import {
  CreateMediaDto,
  UpdateMediaDto,
  MediaResponseDto,
  AddImageDto,
  RemoveImageDto,
  AddYoutubeUrlDto,
  AddVideoUrlDto,
} from '@/common/dto/media.dto';

@ApiTags('Media')
@StaffCan('home_checks', { item: 'home', param: 'propertyId', did: ({ name }) => `Changed the listing of ${name}`, oncePerHour: true })
@UseInterceptors(HomePartAnswers, HomeEdits)
@Controller('properties/:propertyId/media')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Post()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @ApiOperation({ summary: 'Create media for a property' })
  @ApiResponse({
    status: 201,
    description: 'Media created successfully',
    type: MediaResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Property not found' })
  @ApiResponse({
    status: 409,
    description: 'Media already exists for this property',
  })
  async create(
    @Param('propertyId') propertyId: string,
    @Body() dto: CreateMediaDto,
  ) {
    return this.mediaService.create(propertyId, dto);
  }

  @Get()
  @UseGuards(SeesHomeGuard)
  @ApiOperation({ summary: 'Get media by property ID' })
  @ApiResponse({
    status: 200,
    description: 'Media retrieved successfully',
    type: MediaResponseDto,
  })
  @ApiResponse({ status: 204, description: 'No media found' })
  async findByPropertyId(@Param('propertyId') propertyId: string) {
    const media = await this.mediaService.findByPropertyId(propertyId);

    // ✅ Return 204 No Content if not found
    if (!media) {
      return {
        statusCode: HttpStatus.NO_CONTENT,
        message: 'No media found for this property',
        data: null,
      };
    }

    return media;
  }

  @Put()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @ApiOperation({ summary: 'Update media (creates if not exists)' })
  @ApiResponse({
    status: 200,
    description: 'Media updated successfully',
    type: MediaResponseDto,
  })
  async update(
    @Param('propertyId') propertyId: string,
    @Body() dto: UpdateMediaDto,
  ) {
    return this.mediaService.update(propertyId, dto);
  }

  @Post('images')
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @ApiOperation({ summary: 'Add image to property' })
  @ApiResponse({
    status: 200,
    description: 'Image added successfully',
    type: MediaResponseDto,
  })
  async addImage(
    @Param('propertyId') propertyId: string,
    @Body() dto: AddImageDto,
  ) {
    return this.mediaService.addImage(propertyId, dto.imageUrl);
  }

  @Delete('images')
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove image from property' })
  @ApiResponse({ status: 204, description: 'Image removed successfully' })
  @ApiResponse({ status: 404, description: 'Media not found' })
  async removeImage(
    @Param('propertyId') propertyId: string,
    @Body() dto: RemoveImageDto,
  ) {
    return this.mediaService.removeImage(propertyId, dto.imageUrl);
  }

  @Post('youtube')
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @ApiOperation({ summary: 'Add YouTube video URL' })
  @ApiResponse({
    status: 200,
    description: 'YouTube URL added successfully',
    type: MediaResponseDto,
  })
  async addYoutubeUrl(
    @Param('propertyId') propertyId: string,
    @Body() dto: AddYoutubeUrlDto,
  ) {
    return this.mediaService.addYoutubeUrl(propertyId, dto.youtubeUrl);
  }

  @Delete('youtube')
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove YouTube video URL' })
  @ApiResponse({ status: 204, description: 'YouTube URL removed successfully' })
  @ApiResponse({ status: 404, description: 'Media not found' })
  async removeYoutubeUrl(@Param('propertyId') propertyId: string) {
    return this.mediaService.removeYoutubeUrl(propertyId);
  }

  @Post('video')
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @ApiOperation({ summary: 'Add video URL' })
  @ApiResponse({
    status: 200,
    description: 'Video URL added successfully',
    type: MediaResponseDto,
  })
  async addVideoUrl(
    @Param('propertyId') propertyId: string,
    @Body() dto: AddVideoUrlDto,
  ) {
    return this.mediaService.addVideoUrl(propertyId, dto.videoUrl);
  }

  @Delete('video')
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Remove video URL' })
  @ApiResponse({ status: 204, description: 'Video URL removed successfully' })
  @ApiResponse({ status: 404, description: 'Media not found' })
  async removeVideoUrl(@Param('propertyId') propertyId: string) {
    return this.mediaService.removeVideoUrl(propertyId);
  }

  @Delete()
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty('property', 'propertyId', true)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Delete all media' })
  @ApiResponse({ status: 204, description: 'Media deleted successfully' })
  @ApiResponse({ status: 404, description: 'Media not found' })
  async delete(@Param('propertyId') propertyId: string) {
    return this.mediaService.delete(propertyId);
  }
}
