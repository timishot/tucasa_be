// modules/properties/rental-conditions/rental-conditions.module.ts
import { Module } from '@nestjs/common';
import { RentalConditionsController } from './rental-conditions.controller';
import { RentalConditionsService } from './rental-conditions.service';
import { DatabaseModule } from '@/database/database.module';
import { CustomFeesModule } from '@/modules/properties/custom-fees/custom-fees.module';

@Module({
  imports: [DatabaseModule, CustomFeesModule],
  controllers: [RentalConditionsController],
  providers: [RentalConditionsService],
  exports: [RentalConditionsService],
})
export class RentalConditionsModule {}
