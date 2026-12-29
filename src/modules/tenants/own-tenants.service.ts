import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { Users } from '@database/entities';
import { Property } from '@entities/property/property.entity';
import { personName } from '@/common/utils/format';
import { LandlordTenant } from './landlord-tenant.entity';

/** Tenants landlords added themselves, for the rest of TuCasa to ask about, and what those tenants answer. */
@Injectable()
export class OwnTenantsService {
  constructor(@InjectRepository(LandlordTenant) private readonly tenants: Repository<LandlordTenant>) {}

  /** The landlord says this person lives in the home, and they've said so too. */
  livesIn(userId: string, propertyId: string): Promise<boolean> {
    return this.tenants.existsBy({ acceptedById: userId, propertyId, movedOutOn: IsNull() });
  }

  private waiting(user: Users) {
    return this.tenants
      .createQueryBuilder('t')
      .innerJoin(Users, 'u', 'LOWER(u.email) = LOWER(t.email) AND u."emailVerified" = true')
      .where('u.id = :id AND t."landlordUserId" != :id AND t."acceptedById" IS NULL AND t."declinedAt" IS NULL AND t."movedOutOn" IS NULL', { id: user.id });
  }

  /** Landlords who say this person lives in one of their homes, waiting for a yes or no. */
  async asking(user: Users) {
    const rows = await this.waiting(user)
      .innerJoinAndMapOne('t.landlord', Users, 'l', 'l.id = t."landlordUserId" AND l.banned IS NOT TRUE')
      .innerJoinAndMapOne('t.home', Property, 'p', 'p.id = t."propertyId"')
      .orderBy('t.createdAt', 'DESC')
      .getMany();
    return (rows as (LandlordTenant & { landlord: Users; home: Property })[]).map((t) => ({
      id: t.id,
      landlordName: personName(t.landlord) || 'A landlord',
      home: { listingType: t.home.listingType ?? null, lga: t.home.lga ?? null },
      unit: t.unit,
    }));
  }

  /** Yes lets the two of them message. No is kept between this person and TuCasa. */
  async answer(user: Users, id: string, yes: boolean) {
    if (!(await this.waiting(user).andWhere('t.id = :row', { row: id }).getExists())) throw new NotFoundException('This has already been answered, or the landlord took it back.');
    const { affected } = await this.tenants.update({ id, acceptedById: IsNull(), declinedAt: IsNull() }, yes ? { acceptedById: user.id } : { declinedAt: new Date() });
    if (!affected) throw new ConflictException('This has already been answered.');
    return { ok: true };
  }
}
