import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MessageReport, Warning } from '@entities/message/message-report.entity';
import { AgentCode } from '@entities/agent/agent-code.entity';
import { AgentsModule } from '@/modules/agents/agents.module';
import { ApprovalsModule } from '@/modules/approvals/approvals.module';
import { MailModule } from '@/modules/mail/mail.module';
import { MinioModule } from '@/modules/minio/minio.module';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { PaymentsModule } from '@/modules/payments/payments.module';
import { RenewalsModule } from '@/modules/renewals/renewals.module';
import { ReviewsModule } from '@/modules/reviews/reviews.module';
import { SiteVisitsModule } from '@/modules/site-visits/site-visits.module';
import { StaffModule } from '@/modules/staff/staff.module';
import { ViewingsModule } from '@/modules/viewings/viewings.module';
import { AgentDeskService } from './agent-desk.service';
import { AgentListService } from './agent-list.service';
import { AssignService } from './assign.service';
import { BookingListService } from './booking-list.service';
import { CalendarService } from './calendar.service';
import { ChecksService } from './checks.service';
import { DeskController } from './desk.controller';
import { FindService } from './find.service';
import { HelpService } from './help.service';
import { HomeListService } from './home-list.service';
import { HomePageService } from './home-page.service';
import { MoneyListService } from './money-list.service';
import { OverviewService } from './overview.service';
import { PeopleService } from './people.service';
import { ReportMessageController } from './report-message.controller';
import { ZonesService } from './zones.service';

@Module({
  imports: [TypeOrmModule.forFeature([MessageReport, Warning, AgentCode]), AgentsModule, ApprovalsModule, MailModule, MinioModule, NotificationsModule, PaymentsModule, RenewalsModule, ReviewsModule, SiteVisitsModule, StaffModule, ViewingsModule],
  controllers: [DeskController, ReportMessageController],
  providers: [ZonesService, HelpService, PeopleService, BookingListService, MoneyListService, HomeListService, HomePageService, AgentListService, AgentDeskService, ChecksService, FindService, CalendarService, AssignService, OverviewService],
})
export class DeskModule {}
