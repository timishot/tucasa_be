import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { StaffInvite } from '@entities/staff/staff-invite.entity';
import { StaffLog } from '@entities/staff/staff-log.entity';
import { StaffSetting } from '@entities/staff/staff-setting.entity';
import { ApprovalsModule } from '@/modules/approvals/approvals.module';
import { MailModule } from '@/modules/mail/mail.module';
import { StaffModule } from '@/modules/staff/staff.module';
import { ActivityService } from './activity.service';
import { AreasService } from './areas.service';
import { StaffSettingsService } from './staff-settings.service';
import { StaffTeamController } from './staff-team.controller';
import { StaffTeamService } from './staff-team.service';

/** TuCasa's own people, what they did, and where TuCasa is open. */
@Module({
  imports: [TypeOrmModule.forFeature([StaffInvite, StaffLog, StaffSetting]), StaffModule, ApprovalsModule, MailModule],
  controllers: [StaffTeamController],
  providers: [StaffTeamService, ActivityService, AreasService, StaffSettingsService],
  exports: [StaffSettingsService],
})
export class StaffTeamModule {}
