// modules/payments/landlord-share.ts: which shares of a payment are money for the landlord.
import { AllocationType, BeneficiaryType, type PaymentAllocation } from '@entities/payments';

type Share = Pick<PaymentAllocation, 'type' | 'beneficiaryType'>;

/** The part of a caution fee a landlord keeps for damage. The rest of it belongs to the tenant. */
export const isKeptCaution = (a: Share) => a.type === AllocationType.CAUTION_FEE && a.beneficiaryType === BeneficiaryType.LANDLORD;

/** Rent, or what they keep of a caution fee. */
export const isLandlordShare = (a: Share) => a.type === AllocationType.RENT || isKeptCaution(a);

/** Money that leaves TuCasa for a landlord or an agent. */
export const isPayable = (a: Share) => isLandlordShare(a) || a.type === AllocationType.AGENT_COMMISSION;

