// modules/agents/agents.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Booking } from '@entities/booking/booking.entity';
import { PaymentAllocation } from '@entities/payments';
import { DatabaseModule } from '@/database/database.module';
import { MailModule } from '@/modules/mail/mail.module';
import { PaystackModule } from '@/modules/providers/paystack/paystack.module';
import {
  AgentAssignmentsController,
  AgentCodesController,
  AgentCommissionsController,
  AgentRequestsController,
  AgentsController,
} from './agents.controller';
import { AgentsService } from './agents.service';

@Module({
  imports: [DatabaseModule, MailModule, PaystackModule, TypeOrmModule.forFeature([Booking, PaymentAllocation])],
  controllers: [
    AgentsController,
    AgentAssignmentsController,
    AgentCodesController,
    AgentCommissionsController,
    AgentRequestsController,
  ],
  providers: [AgentsService],
  exports: [AgentsService],
})
export class AgentsModule {}
