import { Module } from '@nestjs/common';
import { BookingModule } from '@/modules/booking/booking.module';
import { MarketplaceModule } from '@/modules/marketplace/marketplace.module';
import { MinioModule } from '@/modules/minio/minio.module';
import { TwilioModule } from '@/modules/twilio/twilio.module';
import { ViewingsModule } from '@/modules/viewings/viewings.module';
import { AccountController } from './account.controller';
import { AccountService } from './account.service';

/** A person's own account: where login codes go, and deleting it. */
@Module({
  imports: [BookingModule, MarketplaceModule, MinioModule, TwilioModule, ViewingsModule],
  controllers: [AccountController],
  providers: [AccountService],
})
export class AccountModule {}
