import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Review } from '@entities/review/review.entity';
import { ReviewReport } from '@entities/review/review-report.entity';
import { LivingModule } from '@/modules/living/living.module';
import { MailModule } from '@/modules/mail/mail.module';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { ReviewRemindersService } from './review-reminders.service';
import { ReviewReportsService } from './review-reports.service';
import { ReviewsController } from './reviews.controller';
import { ReviewsService } from './reviews.service';

@Module({
  imports: [TypeOrmModule.forFeature([Review, ReviewReport]), LivingModule, MailModule, NotificationsModule],
  controllers: [ReviewsController],
  providers: [ReviewsService, ReviewReportsService, ReviewRemindersService],
  exports: [ReviewsService],
})
export class ReviewsModule {}
