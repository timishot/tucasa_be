// modules/pricing/fee-rules.ts: which service fee a home has today.
import { type EntityManager } from 'typeorm';
import { OpenArea } from '@entities/area/open-area.entity';
import { FeeRule } from '@entities/payments/fee-rule.entity';
import { PricingSettings } from '@entities/payments/pricing-settings.entity';
import { Property } from '@entities/property/property.entity';
import { todayInLagos } from '@/modules/booking/tenancy';
import { areaOf, type Address } from '@/modules/staff/zones';

export interface FeeTable {
  standard: number;
  rules: Pick<FeeRule, 'city' | 'percent' | 'startsOn' | 'endsOn'>[];
  areas: OpenArea[];
}

type Home = Address & { ownFeePct?: number | null };

const applies = (r: FeeTable['rules'][number], day: string) => r.startsOn <= day && (!r.endsOn || r.endsOn >= day);

/** Rules come newest first: the latest one agreed wins. */
export function everywherePct(t: FeeTable, day: string): number {
  return t.rules.find((r) => !r.city && applies(r, day))?.percent ?? t.standard;
}

export function cityPct(t: FeeTable, city: string, day: string): number {
  return t.rules.find((r) => r.city === city && applies(r, day))?.percent ?? everywherePct(t, day);
}

/** Its own rate, else its city's, else everyone's. */
export function homePct(t: FeeTable, home: Home, day: string): number {
  if (home.ownFeePct != null) return Number(home.ownFeePct);
  const area = areaOf(home, t.areas);
  return area ? cityPct(t, area.name, day) : everywherePct(t, day);
}

export async function feeTable(em: EntityManager): Promise<FeeTable> {
  const [settings, rules, areas] = await Promise.all([em.findOneBy(PricingSettings, { id: 1 }), em.find(FeeRule, { order: { createdAt: 'DESC' } }), em.find(OpenArea)]);
  return { standard: settings ? Number(settings.serviceFeePct) : 10, rules, areas };
}

export async function feePctFor(em: EntityManager, propertyId: string): Promise<number> {
  const [table, home] = await Promise.all([
    feeTable(em),
    em.findOneOrFail(Property, { where: { id: propertyId }, select: { id: true, address: true, street: true, lga: true, state: true, ownFeePct: true } }),
  ]);
  return homePct(table, home, todayInLagos());
}
