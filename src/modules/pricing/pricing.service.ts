import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { todayInLagos } from '@/modules/booking/tenancy';
import { everywherePct, feePctFor, feeTable, homePct } from './fee-rules';

interface HomeRow {
  id: string;
  address: string | null;
  street: string | null;
  lga: string | null;
  state: string | null;
  ownFeePct: string | null;
}

/** TuCasa's service fee, which tenants pay on top of the rent. Staff change it on Pricing, with a second Super admin. */
@Injectable()
export class PricingService {
  constructor(private readonly ds: DataSource) {}

  /** As a fraction of the rent, e.g. 0.1 for 10%. */
  async serviceFeeRate(propertyId: string): Promise<number> {
    return (await feePctFor(this.ds.manager, propertyId)) / 100;
  }

  /** What anyone may see: the usual fee, and the live homes where it's different. */
  async publicView() {
    const day = todayInLagos();
    const table = await feeTable(this.ds.manager);
    const usual = everywherePct(table, day);
    const cities = table.rules.some((r) => r.city);
    const homes: HomeRow[] = await this.ds.query(
      `SELECT "id", "address", "street", "lga", "state", "ownFeePct" FROM "property" WHERE "removedAt" IS NULL AND "status" <> 'draft' ${cities ? '' : 'AND "ownFeePct" IS NOT NULL'}`,
    );
    const different = homes
      .map((h) => [h.id, homePct(table, { ...h, ownFeePct: h.ownFeePct == null ? null : Number(h.ownFeePct) }, day)] as const)
      .filter(([, pct]) => pct !== usual);
    return { serviceFeePct: usual, homes: Object.fromEntries(different) };
  }
}
