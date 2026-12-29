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
  PaymentDispute,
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
import { IdentityCheckModule } from '@/modules/identity-check/identity-check.module';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { MailModule } from '@/modules/mail/mail.module';
import { DisputesService } from '@/modules/payouts/disputes.service';
import { PayoutsService } from '@/modules/payouts/payouts.service';
import { CautionService } from '@/modules/refunds/caution.service';
import { RefundsService } from '@/modules/refunds/refunds.service';
import { CancellationsController } from '@/modules/refunds/cancellations.controller';
import { CancellationsService } from '@/modules/refunds/cancellations.service';
import { AgreementsModule } from '@/modules/agreements/agreements.module';
import { AgentsModule } from '@/modules/agents/agents.module';
import { PricingModule } from '@/modules/pricing/pricing.module';
import { RenewalNoticesModule } from '@/modules/renewals/renewal-notices.module';
import { ViewingsModule } from '@/modules/viewings/viewings.module';

@Module({
  imports: [
    ConfigModule,
    AgreementsModule,
    AgentsModule,
    PricingModule,
    ViewingsModule,
    PaystackModule,
    MailModule,
    IdentityCheckModule,
    NotificationsModule,
    RenewalNoticesModule,
    TypeOrmModule.forFeature([
      Payment,
      PaymentAllocation,
      PaymentEvent,
      Refund,
      PaymentDispute,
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
    CancellationsController,
  ],
  providers: [
    PaymentsService,
    PaystackWebhookService,
    RefundsService,
    PayoutsService,
    DisputesService,
    CancellationsService,
    CautionService,
  ],
  exports: [PaymentsService, PaystackModule, RefundsService, PayoutsService, CautionService],
})
export class PaymentsModule {}
