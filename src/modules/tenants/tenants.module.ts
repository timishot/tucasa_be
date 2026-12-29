import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Booking } from '@entities/booking/booking.entity';
import { Property } from '@entities/property/property.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { Payment } from '@entities/payments';
import { Users } from '@database/entities';
import { MailModule } from '@/modules/mail/mail.module';
import { MinioModule } from '@/modules/minio/minio.module';
import { LandlordTenant } from './landlord-tenant.entity';
import { OwnTenantsService } from './own-tenants.service';
import { TenantAsksController } from './tenant-asks.controller';
import { TenantsController } from './tenants.controller';

@Module({
  imports: [TypeOrmModule.forFeature([LandlordTenant, Landlord, Property, Booking, Payment, Users]), MailModule, MinioModule],
  controllers: [TenantsController, TenantAsksController],
  providers: [OwnTenantsService],
  exports: [OwnTenantsService],
})
export class TenantsModule {}
