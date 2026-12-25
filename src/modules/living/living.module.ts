import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LivingMismatch } from '@entities/living/living-mismatch.entity';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { LivingController } from './living.controller';
import { LivingService } from './living.service';

@Module({
  imports: [TypeOrmModule.forFeature([LivingMismatch]), NotificationsModule],
  controllers: [LivingController],
  providers: [LivingService],
  exports: [LivingService],
})
export class LivingModule {}
