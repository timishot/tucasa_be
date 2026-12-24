import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { BookingsService } from './booking.service';

@Injectable()
export class BookingExpiryService {
  private readonly logger = new Logger(BookingExpiryService.name);

  constructor(private readonly bookingsService: BookingsService) {}

  /**
   * Cron 1: Expire CONFIRMED bookings whose 7-day payment window passed.
   * Runs every hour so the 7-day window is respected within ~1 hour.
   */
  @Cron(CronExpression.EVERY_HOUR, {
    name: 'payment-window-expiry',
    timeZone: 'Africa/Lagos',
  })
  async handlePaymentWindowExpiry(): Promise<void> {
    this.logger.log('⏰ Payment window expiry cron triggered');

    try {
      const count = await this.bookingsService.expireOverduePaymentWindows();
      this.logger.log(
        `✅ Payment window expiry completed — ${count} booking(s) expired`,
      );
    } catch (err) {
      this.logger.error(
        `❌ Payment window expiry failed: ${err.message}`,
        err.stack,
      );
    }
  }

  /** Warns tenants while there's still time to pay. */
  @Cron(CronExpression.EVERY_HOUR, { name: 'payment-window-reminder' })
  async handlePaymentWindowReminder(): Promise<void> {
    try {
      await this.bookingsService.remindBeforePaymentEnds();
    } catch (err) {
      this.logger.error(`Payment reminders failed: ${err.message}`, err.stack);
    }
  }

  /**
   * Cron 2: Expire COMPLETED bookings whose lease has ended.
   * Runs daily at midnight Lagos time.
   */
  @Cron(CronExpression.EVERY_DAY_AT_MIDNIGHT, {
    name: 'lease-expiry',
    timeZone: 'Africa/Lagos',
  })
  async handleLeaseExpiry(): Promise<void> {
    this.logger.log('⏰ Lease expiry cron triggered');

    try {
      const count = await this.bookingsService.expireElapsedBookings();
      this.logger.log(`✅ Lease expiry completed — ${count} lease(s) expired`);
    } catch (err) {
      this.logger.error(`❌ Lease expiry failed: ${err.message}`, err.stack);
    }
  }
}
