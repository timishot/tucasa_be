// modules/properties/custom-fees/custom-fees.module.ts
import { Module } from '@nestjs/common';
import { CustomFeesController } from './custom-fees.controller';
import { CustomFeesService } from './custom-fees.service';
import { DatabaseModule } from '@/database/database.module';

@Module({
  imports: [DatabaseModule],
  controllers: [CustomFeesController],
  providers: [CustomFeesService],
  exports: [CustomFeesService],
})
export class CustomFeesModule {}
