import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Booking } from '@entities/booking/booking.entity';
import { Renewal } from '@entities/renewal/renewal.entity';
import { AgentsModule } from '@/modules/agents/agents.module';
import { PaymentsModule } from '@/modules/payments/payments.module';
import { PricingModule } from '@/modules/pricing/pricing.module';
import { RenewalNoticesModule } from './renewal-notices.module';
import { RenewalsController } from './renewals.controller';
import { RenewalsService } from './renewals.service';

@Module({
  imports: [TypeOrmModule.forFeature([Renewal, Booking]), AgentsModule, PaymentsModule, PricingModule, RenewalNoticesModule],
  controllers: [RenewalsController],
  providers: [RenewalsService],
  exports: [RenewalsService],
})
export class RenewalsModule {}
