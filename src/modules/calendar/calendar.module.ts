import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Booking } from '@entities/booking/booking.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { Property } from '@entities/property/property.entity';
import { Viewing, ViewingSettings } from '@entities/viewing/viewing.entity';
import { CalendarController } from './calendar.controller';
import { CalendarService } from './calendar.service';

@Module({
  imports: [TypeOrmModule.forFeature([Landlord, Property, Booking, Viewing, ViewingSettings])],
  controllers: [CalendarController],
  providers: [CalendarService],
  exports: [CalendarService],
})
export class CalendarModule {}
