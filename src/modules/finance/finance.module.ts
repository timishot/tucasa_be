import { Module } from '@nestjs/common';
import { MailModule } from '@/modules/mail/mail.module';
import { PaymentsModule } from '@/modules/payments/payments.module';
import { FinanceController, InvoicesController } from './finance.controller';
import { FinanceService } from './finance.service';

@Module({
  imports: [MailModule, PaymentsModule],
  controllers: [FinanceController, InvoicesController],
  providers: [FinanceService],
})
export class FinanceModule {}
