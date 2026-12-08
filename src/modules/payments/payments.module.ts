import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ConfigModule } from '@nestjs/config';

import { PaymentsController } from './payments.controller';
import { PaymentsService } from './payments.service';
import {
  Payment,
  PaymentAllocation,
  PaymentEvent,
  Refund,
  Payout,
  LedgerEntry,
  Inspection,
} from '@entities/payments';
import { Booking } from '@entities/booking/booking.entity';
import { Property } from '@entities/property/property.entity';
import { RentalConditions } from '@entities/property/rental-conditions.entity';
import { PaystackWebhookController } from '@/modules/providers/paystack/paystack-webhook.controller';
import { PaystackService } from '@/modules/providers/paystack/paystack.service';
import { PaystackWebhookService } from '@/modules/providers/paystack/paystack-webhook.service';
import { paystackProvider } from '@/modules/providers/paystack/paystack.provider';
import { RefundsService } from '@/modules/refunds/refunds.service';
import { RefundsController } from '@/modules/refunds/refunds.controller';
import { AgentsModule } from '@/modules/agents/agents.module';

@Module({
  imports: [
    ConfigModule,
    AgentsModule,
    TypeOrmModule.forFeature([
      Payment,
      PaymentAllocation,
      PaymentEvent,
      Refund,
      Payout,
      LedgerEntry,
      Inspection,
      Booking,
      Property, // ← added
      RentalConditions,
    ]),
  ],
  controllers: [
    PaymentsController,
    PaystackWebhookController,
    RefundsController,
  ],
  providers: [
    PaymentsService,
    PaystackService,
    PaystackWebhookService,
    RefundsService,
    paystackProvider,
  ],
  exports: [PaymentsService, PaystackService, RefundsService],
})
export class PaymentsModule {}
