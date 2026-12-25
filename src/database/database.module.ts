import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  Users,
} from '@database/entities';
import { Session } from '@entities/auth/session.entity';
import { Account } from '@entities/auth/account.entity';
import { Jwks } from '@entities/auth/jwks.entity';
import { LoginTry } from '@entities/auth/login-try.entity';
import { Verification } from '@entities/auth/verification.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { LandlordVerification } from '@entities/landlord/landlord-verification.entity';
import { Amenities } from '@entities/property/amenities.entity';
import { Area } from '@entities/property/area.entity';
import { CustomFee } from '@entities/property/custom-fee.entity';
import { Media } from '@entities/property/media.entity';
import { Property } from '@entities/property/property.entity';
import { RentalConditions } from '@entities/property/rental-conditions.entity';
import { RulesPreferences } from '@entities/property/rules-preferences.entity';
import { SpaceOverview } from '@entities/property/space-overview.entity';
import { Management } from '@entities/management/management.entity';
import { AgentProfile } from '@entities/agent/agent-profile.entity';
import { AgentAssignment } from '@entities/agent/agent-assignment.entity';
import { AgentRequest } from '@entities/agent/agent-request.entity';
import { AgentCode } from '@entities/agent/agent-code.entity';



@Module({
  imports: [
    TypeOrmModule.forFeature([
      Users,
      Session,
      Account,
      Jwks,
      LoginTry,
      Verification,
      Landlord,
      LandlordVerification,
      Amenities,
      Area,
      CustomFee,
      Media,
      Property,
      RentalConditions,
      RulesPreferences,
      SpaceOverview,
      Management,
      AgentProfile,
      AgentAssignment,
      AgentRequest,
      AgentCode,
    ]),
  ],
  exports: [TypeOrmModule],
})
export class DatabaseModule {}
