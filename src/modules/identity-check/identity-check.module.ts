import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Users } from '@database/entities';
import { IdentityCheck } from '@entities/auth/identity-check.entity';
import { MailModule } from '@/modules/mail/mail.module';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { MinioModule } from '@/modules/minio/minio.module';
import { IdentityCheckController } from './identity-check.controller';
import { IdentityCheckService } from './identity-check.service';

@Module({
  imports: [ConfigModule, MailModule, MinioModule, NotificationsModule, TypeOrmModule.forFeature([IdentityCheck, Users])],
  controllers: [IdentityCheckController],
  providers: [IdentityCheckService],
  exports: [IdentityCheckService],
})
export class IdentityCheckModule {}
