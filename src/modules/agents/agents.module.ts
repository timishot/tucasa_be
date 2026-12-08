// modules/agents/agents.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Booking } from '@entities/booking/booking.entity';
import { DatabaseModule } from '@/database/database.module';
import { MailModule } from '@/modules/mail/mail.module';
import {
  AgentAssignmentsController,
  AgentCodesController,
  AgentRequestsController,
  AgentsController,
} from './agents.controller';
import { AgentsService } from './agents.service';

@Module({
  imports: [DatabaseModule, MailModule, TypeOrmModule.forFeature([Booking])],
  controllers: [
    AgentsController,
    AgentAssignmentsController,
    AgentCodesController,
    AgentRequestsController,
  ],
  providers: [AgentsService],
  exports: [AgentsService],
})
export class AgentsModule {}
