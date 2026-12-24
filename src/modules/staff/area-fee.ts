import type { EntityManager } from 'typeorm';
import { OpenArea } from '@entities/area/open-area.entity';
import { Property } from '@entities/property/property.entity';
import { areaOf } from './zones';

/** The highest inspection fee where this home is, in naira. Everywhere starts at ₦5,000. */
export async function highestFeeFor(em: EntityManager, propertyId: string): Promise<number> {
  const [home, areas] = await Promise.all([
    em.findOne(Property, { where: { id: propertyId }, select: { id: true, address: true, street: true, lga: true, state: true } }),
    em.find(OpenArea),
  ]);
  return (home && areaOf(home, areas)?.maxInspectionFee) || 5000;
}
