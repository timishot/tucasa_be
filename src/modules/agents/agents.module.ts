// modules/agents/agents.module.ts
import { Module } from '@nestjs/common';
import { DatabaseModule } from '@/database/database.module';
import { MailModule } from '@/modules/mail/mail.module';
import {
  AgentAssignmentsController,
  AgentRequestsController,
  AgentsController,
} from './agents.controller';
import { AgentsService } from './agents.service';

@Module({
  imports: [DatabaseModule, MailModule],
  controllers: [AgentsController, AgentAssignmentsController, AgentRequestsController],
  providers: [AgentsService],
  exports: [AgentsService],
})
export class AgentsModule {}
