import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Users } from '@database/entities';
import { LandlordTenant } from './landlord-tenant.entity';

/** Tenants landlords added themselves, for the rest of TuCasa to ask about. */
@Injectable()
export class OwnTenantsService {
  constructor(@InjectRepository(LandlordTenant) private readonly tenants: Repository<LandlordTenant>) {}

  /** The landlord says this person lives in the home, and the email they gave is this person's. */
  livesIn(userId: string, propertyId: string): Promise<boolean> {
    return this.tenants
      .createQueryBuilder('t')
      .innerJoin(Users, 'u', 'LOWER(u.email) = LOWER(t.email) AND u."emailVerified" = true')
      .where('u.id = :userId AND t."propertyId" = :propertyId AND t."movedOutOn" IS NULL', { userId, propertyId })
      .getExists();
  }
}
