// modules/agents/agents.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Booking } from '@entities/booking/booking.entity';
import { PaymentAllocation } from '@entities/payments';
import { DatabaseModule } from '@/database/database.module';
import { IdentityCheckModule } from '@/modules/identity-check/identity-check.module';
import { MinioModule } from '@/modules/minio/minio.module';
import { MailModule } from '@/modules/mail/mail.module';
import { PaystackModule } from '@/modules/providers/paystack/paystack.module';
import {
  AgentAssignmentsController,
  AgentCommissionsController,
  AgentRequestsController,
  AgentsController,
} from './agents.controller';
import { AgentCommissionsService } from './agent-commissions.service';
import { AgentJoiningService } from './agent-joining.service';
import { AgentNoticesService } from './agent-notices.service';
import { AgentsService } from './agents.service';
import { HomePeopleService } from './home-people.service';

@Module({
  imports: [DatabaseModule, IdentityCheckModule, MailModule, MinioModule, PaystackModule, TypeOrmModule.forFeature([Booking, PaymentAllocation])],
  controllers: [
    AgentsController,
    AgentAssignmentsController,
    AgentCommissionsController,
    AgentRequestsController,
  ],
  providers: [AgentCommissionsService, AgentJoiningService, AgentNoticesService, AgentsService, HomePeopleService],
  exports: [AgentJoiningService, AgentNoticesService, AgentsService, HomePeopleService],
})
export class AgentsModule {}
