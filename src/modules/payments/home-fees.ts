import { FeeType, type RentalConditions } from '@entities/property/rental-conditions.entity';

/** One of the landlord's own fees, paid with the rent. */
export interface HomeFee {
  name: string;
  kobo: number;
  frequency: string | null;
  /** The landlord's guess, not an exact amount. */
  estimate: boolean;
}

const kobo = (naira: number | string | null | undefined) => Math.round((Number(naira) || 0) * 100);

/** What a landlord charges on top of the rent. The caution fee is apart: TuCasa holds it and gives it back. */
export function homeFees(rc?: RentalConditions | null): { fees: HomeFee[]; cautionKobo: number } {
  if (!rc) return { fees: [], cautionKobo: 0 };
  const fees: HomeFee[] = [];
  const add = (applies: boolean, name: string, amount: number | string | null | undefined, frequency?: string | null, calculation?: string | null) => {
    if (applies && kobo(amount) > 0) fees.push({ name, kobo: kobo(amount), frequency: frequency ?? null, estimate: calculation === 'estimate' });
  };
  const separate = (type?: FeeType | null) => type === FeeType.SEPARATE;

  add(rc.hasDamageFee && rc.damageType === 'non_refundable', rc.damageDescription || 'Damage fee', rc.damageFee);
  add(rc.hasMiscellaneousFee && separate(rc.miscellaneousType), rc.miscellaneousDescription || 'Other fee', rc.miscellaneousFee);
  for (const f of rc.customFees ?? []) add(separate(f.type), f.name, f.amount, f.frequency);
  add(separate(rc.electricityType), 'Electricity', rc.electricityFee, rc.electricityFrequency, rc.electricityCalculation);
  add(separate(rc.waterType), 'Water', rc.waterFee, rc.waterFrequency, rc.waterCalculation);
  add(separate(rc.wasteDisposalType), 'Waste disposal', rc.wasteDisposalFee, rc.wasteDisposalFrequency, rc.wasteDisposalCalculation);
  add(separate(rc.internetType), 'Internet', rc.internetFee, rc.internetFrequency, rc.internetCalculation);
  return { fees, cautionKobo: rc.hasDamageFee && rc.damageType === 'refundable' ? Math.max(0, kobo(rc.damageFee)) : 0 };
}

export const feesTotal = (fees: HomeFee[]) => fees.reduce((t, f) => t + f.kobo, 0);
