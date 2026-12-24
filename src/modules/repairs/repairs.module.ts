import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Booking } from '@entities/booking/booking.entity';
import { Property } from '@entities/property/property.entity';
import { Repair, RepairEvent } from '@entities/repair/repair.entity';
import { AgentsModule } from '@/modules/agents/agents.module';
import { MailModule } from '@/modules/mail/mail.module';
import { MinioModule } from '@/modules/minio/minio.module';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { RepairNoticesService } from './repair-notices.service';
import { RepairsController } from './repairs.controller';
import { RepairsService } from './repairs.service';

@Module({
  imports: [TypeOrmModule.forFeature([Repair, RepairEvent, Booking, Property]), AgentsModule, MailModule, MinioModule, NotificationsModule],
  controllers: [RepairsController],
  providers: [RepairsService, RepairNoticesService],
})
export class RepairsModule {}
