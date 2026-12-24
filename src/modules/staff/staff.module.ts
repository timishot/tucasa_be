import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OpenArea } from '@entities/area/open-area.entity';
import { Zone } from '@entities/area/zone.entity';
import { Property } from '@entities/property/property.entity';
import { StaffDayOff } from '@entities/staff/staff-day-off.entity';
import { StaffLog } from '@entities/staff/staff-log.entity';
import { StaffMember } from '@entities/staff/staff-member.entity';
import { StaffController } from './staff.controller';
import { StaffInterceptor } from './staff.interceptor';
import { StaffItemsService } from './staff-items.service';
import { StaffService } from './staff.service';

@Module({
  imports: [TypeOrmModule.forFeature([StaffMember, Zone, OpenArea, StaffDayOff, StaffLog, Property])],
  controllers: [StaffController],
  providers: [StaffService, StaffItemsService, { provide: APP_INTERCEPTOR, useClass: StaffInterceptor }],
  exports: [StaffService, StaffItemsService],
})
export class StaffModule {}
