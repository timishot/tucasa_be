import { Module } from '@nestjs/common';
import { MailModule } from '@/modules/mail/mail.module';
import { PaystackModule } from '@/modules/providers/paystack/paystack.module';
import { TwilioModule } from '@/modules/twilio/twilio.module';
import { AccountCodesService } from './account-codes.service';
import { PayoutAccountsController } from './payout-accounts.controller';
import { PayoutAccountsService } from './payout-accounts.service';

/** Where landlords and agents are paid, and the code that proves a new account is theirs. */
@Module({
  imports: [MailModule, PaystackModule, TwilioModule],
  controllers: [PayoutAccountsController],
  providers: [AccountCodesService, PayoutAccountsService],
  exports: [AccountCodesService, PayoutAccountsService],
})
export class PayoutAccountsModule {}
