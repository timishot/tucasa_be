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
  PayoutSettings,
  LedgerEntry,
  Inspection,
} from '@entities/payments';
import { Booking } from '@entities/booking/booking.entity';
import { Property } from '@entities/property/property.entity';
import { RentalConditions } from '@entities/property/rental-conditions.entity';
import { PaystackWebhookController } from '@/modules/providers/paystack/paystack-webhook.controller';
import { PaystackWebhookService } from '@/modules/providers/paystack/paystack-webhook.service';
import { PaystackModule } from '@/modules/providers/paystack/paystack.module';
import { MailModule } from '@/modules/mail/mail.module';
import { PayoutsService } from '@/modules/payouts/payouts.service';
import { RefundsService } from '@/modules/refunds/refunds.service';
import { RefundsController } from '@/modules/refunds/refunds.controller';
import { CancellationsController } from '@/modules/refunds/cancellations.controller';
import { CancellationsService } from '@/modules/refunds/cancellations.service';
import { AgentsModule } from '@/modules/agents/agents.module';
import { PricingModule } from '@/modules/pricing/pricing.module';
import { ViewingsModule } from '@/modules/viewings/viewings.module';

@Module({
  imports: [
    ConfigModule,
    AgentsModule,
    PricingModule,
    ViewingsModule,
    PaystackModule,
    MailModule,
    TypeOrmModule.forFeature([
      Payment,
      PaymentAllocation,
      PaymentEvent,
      Refund,
      Payout,
      PayoutSettings,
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
    CancellationsController,
  ],
  providers: [
    PaymentsService,
    PaystackWebhookService,
    RefundsService,
    PayoutsService,
    CancellationsService,
  ],
  exports: [PaymentsService, PaystackModule, RefundsService, PayoutsService],
})
export class PaymentsModule {}
