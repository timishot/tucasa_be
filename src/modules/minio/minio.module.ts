import { Module } from '@nestjs/common';
import { MinioController } from './minio.controller';
import { MinioService } from './minio.service';
import { PrivatePhotosService } from './private-photos.service';

@Module({
  providers: [MinioService, PrivatePhotosService],
  exports: [MinioService, PrivatePhotosService],
  controllers: [MinioController],
})
export class MinioModule {}
