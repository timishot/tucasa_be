// modules/properties/space-overview/space-overview.module.ts
import { Module } from '@nestjs/common';
import { SpaceOverviewController } from './space-overview.controller';
import { SpaceOverviewService } from './space-overview.service';
import { DatabaseModule } from '@/database/database.module';

@Module({
  imports: [DatabaseModule],
  controllers: [SpaceOverviewController],
  providers: [SpaceOverviewService],
  exports: [SpaceOverviewService],
})
export class SpaceOverviewModule {}
