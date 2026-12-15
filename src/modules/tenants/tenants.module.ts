import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Booking } from '@entities/booking/booking.entity';
import { Property } from '@entities/property/property.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { Payment } from '@entities/payments';
import { LandlordTenant } from './landlord-tenant.entity';
import { TenantsController } from './tenants.controller';

@Module({
  imports: [TypeOrmModule.forFeature([LandlordTenant, Landlord, Property, Booking, Payment])],
  controllers: [TenantsController],
})
export class TenantsModule {}
