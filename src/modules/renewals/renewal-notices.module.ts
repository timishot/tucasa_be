import { Module } from '@nestjs/common';
import { AgentsModule } from '@/modules/agents/agents.module';
import { MailModule } from '@/modules/mail/mail.module';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { RenewalNoticesService } from './renewal-notices.service';

/** On its own because payments and renewals both use it, and renewals uses payments. */
@Module({
  imports: [AgentsModule, MailModule, NotificationsModule],
  providers: [RenewalNoticesService],
  exports: [RenewalNoticesService],
})
export class RenewalNoticesModule {}
