import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PaystackService } from './paystack.service';
import { paystackProvider } from './paystack.provider';

/** The Paystack client, shared by payments, payouts and agents. */
@Module({
  imports: [ConfigModule],
  providers: [PaystackService, paystackProvider],
  exports: [PaystackService],
})
export class PaystackModule {}
