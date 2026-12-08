// modules/landlords/landlords.module.ts
import { forwardRef, Module } from '@nestjs/common';
import { LandlordsController } from './landlords.controller';
import { LandlordsService } from './landlords.service';
import { DatabaseModule } from '@/database/database.module';
import { VerificationModule } from '../verification/verification.module';
import { PropertiesModule } from '@/modules/properties/properties.module';
import { ManagementModule } from '@/modules/management/management.module';

@Module({
  imports: [
    DatabaseModule,
    forwardRef(() => VerificationModule),
    forwardRef(() => PropertiesModule),
    ManagementModule
  ],
  controllers: [LandlordsController],
  providers: [LandlordsService],
  exports: [LandlordsService],
})
export class LandlordsModule {}
