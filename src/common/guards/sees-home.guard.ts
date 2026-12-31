import { type CanActivate, type ExecutionContext, Injectable, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import { DataSource } from 'typeorm';
import { Role } from '@/common/enums/role.enum';

/**
 * Parts of a home follow the same rule as the home (GET /properties/:id): live and rented ones are for everyone
 * logged in, the rest for the landlord, the agent who listed it or looks after it, and staff.
 */
@Injectable()
export class SeesHomeGuard implements CanActivate {
  constructor(private readonly ds: DataSource) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user, params } = context.switchToHttp().getRequest();
    if (user?.role === Role.ADMIN) return true;
    // Extra fees are reached through the home's rental conditions.
    const [id, column] = params.rentalConditionId ? [params.rentalConditionId, `(SELECT c."propertyId" FROM "rental_conditions" c WHERE c."id" = $1)`] : [params.propertyId, '$1'];
    const [home] = isUUID(id)
      ? await this.ds.query(
          `SELECT 1 FROM "property" p JOIN "landlord" l ON l."id" = p."landlordId" JOIN "user" u ON u."id" = l."userId"
            WHERE p."id" = ${column} AND (
              p."status" = 'rented' OR (p."status" = 'published' AND u."banned" IS NOT TRUE) OR l."userId" = $2
              OR EXISTS (SELECT 1 FROM "agent_assignment" a JOIN "agent_profile" g ON g."id" = a."agentId"
                          WHERE g."userId" = $2 AND g."status" = 'active' AND a."status" = 'active' AND a."landlordId" = p."landlordId"
                            AND p."removedAt" IS NULL AND (p."status" <> 'draft' OR p."listedById" = $2)
                            AND (COALESCE(cardinality(a."propertyIds"), 0) = 0 OR p."id" = ANY(a."propertyIds"))))`,
          [id, user?.id ?? null],
        )
      : [];
    if (!home) throw new NotFoundException('Property not found');
    return true;
  }
}
