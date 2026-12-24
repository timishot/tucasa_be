import {
  applyDecorators,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
  SetMetadata,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DataSource } from 'typeorm';
import { Role } from '@/common/enums/role.enum';
import { Property } from '@entities/property/property.entity';
import { RentalConditions } from '@entities/property/rental-conditions.entity';
import { CustomFee } from '@entities/property/custom-fee.entity';
import { Landlord } from '@entities/landlord/landlord.entity';

/**
 * Where the guard finds the property in the route:
 * - property:        a property id
 * - rentalCondition: a rental-conditions id (resolved to its property)
 * - customFee:       a custom-fee id (resolved via its rental condition)
 */
export type PropertyRef = 'property' | 'rentalCondition' | 'customFee';

interface OwnsPropertyOptions {
  ref: PropertyRef;
  param: string;
  /** The agent their landlord lets list homes may do this too. */
  agentsToo?: boolean;
}

const OWNS_PROPERTY_KEY = 'OWNS_PROPERTY';

@Injectable()
export class PropertyOwnerGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly dataSource: DataSource,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options = this.reflector.getAllAndOverride<OwnsPropertyOptions>(
      OWNS_PROPERTY_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!options) return true;

    const request = context.switchToHttp().getRequest();
    const user = request.user;
    if (!user) throw new UnauthorizedException();

    if (user.role === Role.ADMIN) return true;

    const id: string | undefined = request.params?.[options.param];
    if (!id) throw new NotFoundException('Property not found');

    const propertyId = await this.resolvePropertyId(options.ref, id);

    const owner = await this.dataSource
      .getRepository(Property)
      .createQueryBuilder('property')
      .innerJoin(Landlord, 'landlord', 'landlord.id = property.landlordId')
      .where('property.id = :propertyId', { propertyId })
      .select('landlord.userId', 'userId')
      .addSelect('landlord.id', 'landlordId')
      .getRawOne<{ userId: string; landlordId: string }>();

    if (!owner) throw new NotFoundException('Property not found');
    if (owner.userId !== user.id && !(options.agentsToo && (await this.listsFor(user.id, owner.landlordId, propertyId)))) {
      throw new ForbiddenException('You can only manage your own properties');
    }

    return true;
  }

  /** Their agent, allowed to list, working on a home they started that isn't with the landlord or TuCasa. */
  private async listsFor(userId: string, landlordId: string, propertyId: string): Promise<boolean> {
    const [row] = await this.dataSource.query(
      `SELECT 1 FROM "agent_assignment" a JOIN "agent_profile" g ON g."id" = a."agentId"
        JOIN "property" p ON p."id" = $3::uuid AND p."listedById" = $1 AND p."status" = 'draft' AND p."forLandlordSince" IS NULL AND p."forIdCheckSince" IS NULL
        WHERE g."userId" = $1 AND g."status" = 'active' AND a."landlordId" = $2 AND a."status" = 'active'
          AND (a."permissions"->>'listings')::boolean`,
      [userId, landlordId, propertyId],
    );
    return !!row;
  }

  private async resolvePropertyId(
    ref: PropertyRef,
    id: string,
  ): Promise<string> {
    switch (ref) {
      case 'property':
        return id;

      case 'rentalCondition': {
        const rc = await this.dataSource
          .getRepository(RentalConditions)
          .findOne({ where: { id }, select: { id: true, propertyId: true } });
        if (!rc) throw new NotFoundException('Rental conditions not found');
        return rc.propertyId;
      }

      case 'customFee': {
        const fee = await this.dataSource.getRepository(CustomFee).findOne({
          where: { id },
          select: { id: true, rentalConditionId: true },
        });
        if (!fee) throw new NotFoundException('Custom fee not found');
        return this.resolvePropertyId('rentalCondition', fee.rentalConditionId);
      }
    }
  }
}

/**
 * Only the landlord/agent who owns the property (or an admin) may proceed.
 *
 * @example @OwnsProperty()                                  // :propertyId
 * @example @OwnsProperty('property', 'id')                  // :id is a property id
 * @example @OwnsProperty('rentalCondition', 'rentalConditionId')
 * @example @OwnsProperty('customFee', 'id')
 */
export const OwnsProperty = (
  ref: PropertyRef = 'property',
  param = 'propertyId',
  agentsToo = false,
) =>
  applyDecorators(
    SetMetadata(OWNS_PROPERTY_KEY, { ref, param, agentsToo } satisfies OwnsPropertyOptions),
    UseGuards(PropertyOwnerGuard),
  );
