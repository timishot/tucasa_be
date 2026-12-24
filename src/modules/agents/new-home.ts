import type { EntityManager } from 'typeorm';
import type { Property } from '@entities/property/property.entity';

/** A home in an area a caretaker covers for this landlord goes to that caretaker too. */
export async function includeNewHome(m: EntityManager, home: Pick<Property, 'id' | 'landlordId' | 'lga'>): Promise<void> {
  if (!home.lga) return;
  await m.query(
    `UPDATE "agent_assignment" SET "propertyIds" = array_append("propertyIds", $1::uuid)
     WHERE "landlordId" = $2 AND "status" = 'active' AND "propertyIds" IS NOT NULL
       AND $3 = ANY("areas") AND NOT ($1::uuid = ANY("propertyIds"))`,
    [home.id, home.landlordId, home.lga],
  );
}
