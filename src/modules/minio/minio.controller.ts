import { Controller, Get, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { MAX_ID_FILE_BYTES, type UploadedDocument } from '@/common/utils/file-type';
import { Users } from '@database/entities';
import { DocumentsService } from './documents.service';
import { MinioService } from './minio.service';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { StaffCan } from '@/modules/staff/staff-can';

@ApiTags('Minio')
@Controller('uploads')
export class MinioController {
  constructor(
    private readonly minioService: MinioService,
    private readonly documents: DocumentsService,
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
  async getPresignedUrl(@Query('contentType') contentType: string) {
    return await this.minioService.getPresignedUploadUrl(contentType);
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
