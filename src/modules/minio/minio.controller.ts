import { Controller, Get, Query } from '@nestjs/common';
import { MinioService } from './minio.service';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';

@ApiTags('Minio')
@Controller('uploads')
export class MinioController {
  constructor(private readonly minioService: MinioService) {}

  @Get('presigned-url')
  @ApiOperation({ summary: 'Get Presigned Upload URL' })
  async getPresignedUrl(@Query('contentType') contentType: string) {
    return await this.minioService.getPresignedUploadUrl(contentType);
  }

  // Signs a read for ANY key in the bucket, so only admins may use it
  // (e.g. to open documents under review).
  @Get('download-url')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Get Presigned Download URL' })
  async getDownloadUrl(@Query('fileName') fileName: string) {
    return await this.minioService.getPresignedDownloadUrl(fileName);
  }
}
