import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AgreementAcceptance } from '@entities/agreement/agreement-acceptance.entity';
import { AgreementAsk } from '@entities/agreement/agreement-ask.entity';
import { AgreementVersion } from '@entities/agreement/agreement-version.entity';
import { Agreement } from '@entities/agreement/agreement.entity';
import { AgentsModule } from '@/modules/agents/agents.module';
import { MailModule } from '@/modules/mail/mail.module';
import { AgreementsController } from './agreements.controller';
import { AgreementsService } from './agreements.service';
import { WordingService } from './wording.service';

@Module({
  imports: [TypeOrmModule.forFeature([Agreement, AgreementAcceptance, AgreementAsk, AgreementVersion]), AgentsModule, MailModule],
  controllers: [AgreementsController],
  providers: [AgreementsService, WordingService],
  exports: [AgreementsService, WordingService],
})
export class AgreementsModule {}
