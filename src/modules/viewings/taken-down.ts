import { In, type EntityManager } from 'typeorm';
import { FlagStatus, PropertyFlag } from '@entities/viewing/viewing.entity';
import { PropertyStatus } from '@entities/property/property.entity';

export type TakenDown = FlagStatus.UNDER_REVIEW | FlagStatus.UPHELD;

/** Homes TuCasa took down, and whether it's still looking into them. A newer report never replaces that decision. */
export async function takenDownHomes(m: EntityManager, propertyIds: string[]): Promise<Map<string, TakenDown>> {
  if (!propertyIds.length) return new Map();
  const flags = await m.find(PropertyFlag, { where: { propertyId: In(propertyIds), status: In([FlagStatus.UNDER_REVIEW, FlagStatus.UPHELD]) }, select: { id: true, propertyId: true, status: true } });
  const down = new Map<string, TakenDown>();
  for (const f of flags) if (down.get(f.propertyId) !== FlagStatus.UNDER_REVIEW) down.set(f.propertyId, f.status as TakenDown);
  return down;
}

/** What a home goes back to when nobody rents it any more: live, unless TuCasa took it down. */
export async function statusOnceEmpty(m: EntityManager, propertyId: string): Promise<PropertyStatus> {
  return (await takenDownHomes(m, [propertyId])).size ? PropertyStatus.INACTIVE : PropertyStatus.PUBLISHED;
}
