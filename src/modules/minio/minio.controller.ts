import { Controller, Get, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { MAX_ID_FILE_BYTES, type UploadedDocument } from '@/common/utils/file-type';
import { limit } from '@/common/utils/limits';
import { Users } from '@database/entities';
import { DataSource } from 'typeorm';
import { DocumentsService } from './documents.service';
import { MinioService, mostBytes } from './minio.service';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { StaffCan } from '@/modules/staff/staff-can';

/** What one person may upload in a day: about 30 videos, or hundreds of photos. */
const MB_A_DAY = 3000;

@ApiTags('Minio')
@Controller('uploads')
export class MinioController {
  constructor(
    private readonly minioService: MinioService,
    private readonly documents: DocumentsService,
    private readonly ds: DataSource,
  ) {}

  @Post('document')
  @Roles([ROLE.TENANT, ROLE.AGENT])
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Keep a private document to send with a request or an application' })
  @UseInterceptors(FileInterceptor('document', { limits: { fileSize: MAX_ID_FILE_BYTES, files: 1 } }))
  keepDocument(@CurrentUser() user: Users, @UploadedFile() file?: UploadedDocument) {
    return this.documents.keep(user.id, file);
  }

  @Get('presigned-url')
  @ApiOperation({ summary: 'Get Presigned Upload URL' })
  async getPresignedUrl(@CurrentUser() user: Users, @Query('contentType') contentType: string, @Query('size') size?: string) {
    const bytes = size === undefined ? undefined : Number(size);
    const link = await this.minioService.getPresignedUploadUrl(contentType, bytes);
    await limit(this.ds, `upload:${user.id}`, MB_A_DAY, 'day', "You've uploaded a lot of files today. Try again tomorrow.", Math.ceil((bytes ?? mostBytes(contentType)) / (1024 * 1024)));
    return link;
  }

  // Signs a read for ANY key in the bucket, so only admins may use it
  // (e.g. to open documents under review).
  @Get('download-url')
  @StaffCan('identity')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Get Presigned Download URL' })
  async getDownloadUrl(@Query('fileName') fileName: string) {
    return await this.minioService.getPresignedDownloadUrl(fileName);
  }
}
