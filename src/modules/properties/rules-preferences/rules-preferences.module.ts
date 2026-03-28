// modules/properties/rules-preferences/rules-preferences.module.ts
import { Module } from '@nestjs/common';
import { RulesPreferencesController } from './rules-preferences.controller';
import { RulesPreferencesService } from './rules-preferences.service';
import { DatabaseModule } from '@/database/database.module';

@Module({
  imports: [DatabaseModule],
  controllers: [RulesPreferencesController],
  providers: [RulesPreferencesService],
  exports: [RulesPreferencesService],
})
export class RulesPreferencesModule {}
