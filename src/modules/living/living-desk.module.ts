import { Module } from '@nestjs/common';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { SiteVisitsModule } from '@/modules/site-visits/site-visits.module';
import { StaffModule } from '@/modules/staff/staff.module';
import { LivingDeskController } from './living-desk.controller';
import { LivingDeskService } from './living-desk.service';
import { LivingModule } from './living.module';

/** Apart from LivingModule, because site visits need that one. */
@Module({
  imports: [LivingModule, NotificationsModule, SiteVisitsModule, StaffModule],
  controllers: [LivingDeskController],
  providers: [LivingDeskService],
})
export class LivingDeskModule {}
