// modules/agreements/agreement-text.ts: turns the standard wording and one booking's terms into the text people read.
// Each part starts with this booking's own facts, then the published wording, so new wording never breaks a filled-in copy.
import { AGREEMENT_PARTS, type AgreementPart, type AgreementWording } from '@entities/agreement/agreement-version.entity';
import type { AgreementTerms } from '@entities/agreement/agreement.entity';
import { YesNo, YesNoNegotiable, SmokingOption, type RulesPreferences } from '@entities/property/rules-preferences.entity';
import { nairaFromKobo } from '@/common/utils/format';
import { feesTotal } from '@/modules/payments/home-fees';
import { capital, theHome } from '@/modules/notifications/notification-words';

export interface AgreementSection {
  title: string;
  /** One line per paragraph. */
  text: string[];
}

/** Another year, added when a renewal was paid. */
export interface AgreementPage {
  bookingId: string;
  from: string;
  to: string;
  rentKobo: number;
  agreedAt: Date | null;
}

const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' });
/** "1 January 2027" from "2027-01-01". */
export const longDay = (day: string) => DAY.format(new Date(day));

const paragraphs = (text: string) => text.split(/\n+/).map((p) => p.trim()).filter(Boolean);
export const forTime = (months: number) => (months === 12 ? 'for the year' : `for ${months} months`);

/** The landlord's rules, each as a short sentence without its full stop. Mirrors the website's lib/listing/houseRules.ts. */
export function houseRules(r?: RulesPreferences | null): string[] {
  if (!r) return [];
  const rules: string[] = [];
  if (r.smokingAllowed === SmokingOption.NO) rules.push('No smoking');
  if (r.smokingAllowed === SmokingOption.OUTSIDE_ONLY) rules.push('Smoking outside only');
  if (r.petsAllowed === YesNoNegotiable.NO) rules.push('No pets');
  if (r.petsAllowed === YesNoNegotiable.NEGOTIABLE) rules.push('Pets by agreement');
  if (r.musicalInstruments === YesNoNegotiable.NO) rules.push('No musical instruments');
  if (r.couplesAllowed === YesNo.NO) rules.push('No couples');
  if (r.additionalRules?.trim()) rules.push(capital(r.additionalRules.trim().replace(/\.$/, '')));
  return rules;
}

/** The wording as published, with nothing filled in. */
export const standardSections = (w: AgreementWording): AgreementSection[] => AGREEMENT_PARTS.map(({ key, title }) => ({ title, text: paragraphs(w[key]) }));

export function filledSections(w: AgreementWording, t: AgreementTerms, showAddress: boolean): AgreementSection[] {
  const where = [t.home.lga, t.home.state].filter(Boolean).join(', ');
  const kind = capital(theHome({ listingType: t.home.listingType }).replace(/^the /, ''));
  const fees = t.fees.map((f) => `${f.name} ${nairaFromKobo(f.kobo)}`).join(', ');
  const facts: Partial<Record<AgreementPart, string[]>> = {
    home: [`${[kind, where].filter(Boolean).join(' in ')}.`, showAddress ? `Address: ${t.address}.` : 'The full address is added when the tenant pays.'],
    dates: [`From ${longDay(t.from)} to ${longDay(t.to)}.`],
    money: [
      `The rent is ${nairaFromKobo(t.rentKobo)} ${forTime(t.months)}.`,
      t.fees.length ? `The landlord's fees are ${nairaFromKobo(feesTotal(t.fees))}: ${fees}.` : 'The landlord charges no other fees.',
    ],
    caution: [t.cautionKobo ? `The caution fee is ${nairaFromKobo(t.cautionKobo)}.` : 'This home has no caution fee.'],
    rules: t.rules.length ? [`${t.rules.join('. ')}.`] : ['The landlord has set no extra rules.'],
  };
  return AGREEMENT_PARTS.map(({ key, title }) => ({ title, text: [...(facts[key] ?? []), ...paragraphs(w[key])] }));
}

const yearOf = (day: string) => day.slice(0, 4);
export const pageTitle = (p: Pick<AgreementPage, 'from'>) => `${yearOf(p.from)} page`;

export const pageSection = (p: AgreementPage, months: number): AgreementSection => ({
  title: pageTitle(p),
  text: [`The tenancy continues from ${longDay(p.from)} to ${longDay(p.to)}.`, `The rent is ${nairaFromKobo(p.rentKobo)} ${forTime(months)}.`, 'Everything else stays the same.'],
});
