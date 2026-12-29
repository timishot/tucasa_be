import { Module } from '@nestjs/common';
import { DocumentsService } from './documents.service';
import { MinioController } from './minio.controller';
import { MinioService } from './minio.service';
import { PrivatePhotosService } from './private-photos.service';

@Module({
  providers: [MinioService, DocumentsService, PrivatePhotosService],
  exports: [MinioService, DocumentsService, PrivatePhotosService],
  controllers: [MinioController],
})
export class MinioModule {}
