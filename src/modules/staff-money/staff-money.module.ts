import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { BankChange } from '@entities/staff/bank-change.entity';
import { RefundCase } from '@entities/staff/refund-case.entity';
import { ApprovalsModule } from '@/modules/approvals/approvals.module';
import { BookingModule } from '@/modules/booking/booking.module';
import { MailModule } from '@/modules/mail/mail.module';
import { MinioModule } from '@/modules/minio/minio.module';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { PaymentsModule } from '@/modules/payments/payments.module';
import { StaffModule } from '@/modules/staff/staff.module';
import { PayoutAccountsModule } from '@/modules/payout-accounts/payout-accounts.module';
import { ViewingsModule } from '@/modules/viewings/viewings.module';
import { BankChangesService } from './bank-changes.service';
import { FeesService } from './fees.service';
import { MoneyGateService } from './money-gate.service';
import { PayoutBatchesService } from './payout-batches.service';
import { RefundCasesService } from './refund-cases.service';
import { RemovalsService } from './removals.service';
import { StaffMoneyController } from './staff-money.controller';
import { StaffRefundsService } from './staff-refunds.service';

/** Refunds, payouts, bank accounts, fees and removals, with a second person where TuCasa needs one. */
@Module({
  imports: [TypeOrmModule.forFeature([RefundCase, BankChange]), ApprovalsModule, StaffModule, PaymentsModule, BookingModule, ViewingsModule, NotificationsModule, MailModule, MinioModule, PayoutAccountsModule],
  controllers: [StaffMoneyController],
  providers: [MoneyGateService, RefundCasesService, StaffRefundsService, PayoutBatchesService, BankChangesService, FeesService, RemovalsService],
})
export class StaffMoneyModule {}
