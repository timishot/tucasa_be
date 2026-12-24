import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Booking } from '@entities/booking/booking.entity';
import { MoveOut } from '@entities/moving-out/move-out.entity';
import { AgentsModule } from '@/modules/agents/agents.module';
import { BookingModule } from '@/modules/booking/booking.module';
import { MailModule } from '@/modules/mail/mail.module';
import { MinioModule } from '@/modules/minio/minio.module';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { PaymentsModule } from '@/modules/payments/payments.module';
import { MoveOutNoticesService } from './move-out-notices.service';
import { MovingOutController } from './moving-out.controller';
import { MovingOutService } from './moving-out.service';

@Module({
  imports: [TypeOrmModule.forFeature([MoveOut, Booking]), AgentsModule, BookingModule, MailModule, MinioModule, NotificationsModule, PaymentsModule],
  controllers: [MovingOutController],
  providers: [MovingOutService, MoveOutNoticesService],
})
export class MovingOutModule {}
