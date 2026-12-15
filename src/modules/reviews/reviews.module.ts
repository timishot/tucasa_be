import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Users } from '@database/entities';
import { Booking } from '@entities/booking/booking.entity';
import { Property } from '@entities/property/property.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { Payment } from '@entities/payments';
import { Review } from './review.entity';
import { ReviewsController } from './reviews.controller';

@Module({
  imports: [TypeOrmModule.forFeature([Review, Booking, Property, Landlord, Payment, Users])],
  controllers: [ReviewsController],
})
export class ReviewsModule {}
