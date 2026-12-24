import { ViewingsModule } from '@/modules/viewings/viewings.module';
// modules/bookings/booking.module.ts
import { MinioModule } from '@/modules/minio/minio.module';
import { CalendarModule } from '@/modules/calendar/calendar.module';
import { AgreementsModule } from '@/modules/agreements/agreements.module';
import { IdentityCheckModule } from '@/modules/identity-check/identity-check.module';
import { NotificationsModule } from '@/modules/notifications/notifications.module';
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { Booking } from '@entities/booking/booking.entity';
import { Property } from '@entities/property/property.entity';
import { Users } from '@database/entities';
import { PropertiesModule } from '@/modules/properties/properties.module';
import { LandlordsModule } from '@/modules/landords/landlords.module';
import { AgentsModule } from '@/modules/agents/agents.module';
import { BookingsController } from '@/modules/booking/booking.controller';
import { RequestDocumentsService } from '@/modules/booking/request-documents.service';
import { BookingsService } from '@/modules/booking/booking.service';
import { BookingExpiryService } from '@/modules/booking/booking-expiry.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Booking, Property, Users]),
    PropertiesModule,
    LandlordsModule,
    AgentsModule,
    ViewingsModule,
    IdentityCheckModule,
    NotificationsModule,
    AgreementsModule,
    CalendarModule,
    MinioModule,
  ],
  controllers: [BookingsController],
  providers: [BookingsService, RequestDocumentsService, BookingExpiryService],
  exports: [BookingsService],
})
export class BookingModule {}
