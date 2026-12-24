import { In, type EntityManager } from 'typeorm';
import { FlagStatus, PropertyFlag } from '@entities/viewing/viewing.entity';
import { PropertyStatus } from '@entities/property/property.entity';

export type TakenDown = FlagStatus.UNDER_REVIEW | FlagStatus.UPHELD;

/** Homes TuCasa took down, and whether it's still looking into them. Only the latest flag counts. */
export async function takenDownHomes(m: EntityManager, propertyIds: string[]): Promise<Map<string, TakenDown>> {
  if (!propertyIds.length) return new Map();
  const flags = await m.find(PropertyFlag, { where: { propertyId: In(propertyIds) }, order: { createdAt: 'ASC' }, select: { id: true, propertyId: true, status: true, createdAt: true } });
  const latest = new Map(flags.map((f) => [f.propertyId, f.status]));
  return new Map([...latest].filter((x): x is [string, TakenDown] => x[1] === FlagStatus.UNDER_REVIEW || x[1] === FlagStatus.UPHELD));
}

/** What a home goes back to when nobody rents it any more: live, unless TuCasa took it down. */
export async function statusOnceEmpty(m: EntityManager, propertyId: string): Promise<PropertyStatus> {
  return (await takenDownHomes(m, [propertyId])).size ? PropertyStatus.INACTIVE : PropertyStatus.PUBLISHED;
}
