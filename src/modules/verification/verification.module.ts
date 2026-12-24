// modules/verification/verification.module.ts
import { forwardRef, Module } from '@nestjs/common';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { VerificationController } from './verification.controller';
import { VerificationService } from './verification.service';
import { DatabaseModule } from '@/database/database.module';
import { LandlordsModule } from '@/modules/landords/landlords.module';
import { MinioModule } from '@/modules/minio/minio.module';
import { TwilioModule } from '@/modules/twilio/twilio.module';

@Module({
  imports: [DatabaseModule, NotificationsModule, MinioModule, TwilioModule, forwardRef(() => LandlordsModule)],
  controllers: [VerificationController],
  providers: [VerificationService],
  exports: [VerificationService],
})
export class VerificationModule {}
