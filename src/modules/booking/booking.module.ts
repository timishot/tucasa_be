import { ViewingsModule } from '@/modules/viewings/viewings.module';
// modules/bookings/booking.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Booking } from '@entities/booking/booking.entity';
import { Property } from '@entities/property/property.entity';
import { Users } from '@database/entities';
import { PropertiesModule } from '@/modules/properties/properties.module';
import { LandlordsModule } from '@/modules/landords/landlords.module';
import { AgentsModule } from '@/modules/agents/agents.module';
import { BookingsController } from '@/modules/booking/booking.controller';
import { BookingsService } from '@/modules/booking/booking.service';
import { BookingExpiryService } from '@/modules/booking/booking-expiry.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Booking, Property, Users]),
    PropertiesModule,
    LandlordsModule,
    AgentsModule,
    ViewingsModule,
  ],
  controllers: [BookingsController],
  providers: [BookingsService, BookingExpiryService],
  exports: [BookingsService],
})
export class BookingModule {}
