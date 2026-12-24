import { AGREEMENT_PARTS, type AgreementWording } from '@entities/agreement/agreement-version.entity';
import type { AgreementTerms } from '@entities/agreement/agreement.entity';
import { homeFees } from '@/modules/payments/home-fees';
import { filledSections, houseRules, pageSection, standardSections } from './agreement-text';

const wording = Object.fromEntries(AGREEMENT_PARTS.map((p) => [p.key, `Standard ${p.key}.`])) as AgreementWording;
const terms: AgreementTerms = {
  landlord: 'Segun Adebayo',
  tenant: 'Ada Okafor',
  agent: null,
  home: { listingType: 'apartment', lga: 'Akure South', state: 'Ondo' },
  address: '14 Oluwatuyi Street, Akure South, Ondo',
  from: '2027-01-01',
  to: '2027-12-31',
  months: 12,
  rentKobo: 55_000_000,
  fees: [{ name: 'Water', kobo: 8_200_000, frequency: 'yearly', estimate: false }],
  cautionKobo: 5_500_000,
  rules: ['No parties'],
};
const textOf = (t: AgreementTerms, showAddress = false) => Object.fromEntries(filledSections(wording, t, showAddress).map((s) => [s.title, s.text.join(' ')]));

describe('The agreement text', () => {
  it('puts the facts of the booking before the published wording', () => {
    const t = textOf(terms);
    expect(t['Dates']).toBe('From 1 January 2027 to 31 December 2027. Standard dates.');
    expect(t['Rent and fees']).toBe("The rent is ₦550,000 for the year. The landlord's fees are ₦82,000: Water ₦82,000. Standard money.");
    expect(t['Caution fee']).toBe('The caution fee is ₦55,000. Standard caution.');
    expect(t['House rules']).toBe('No parties. Standard rules.');
    expect(t['Repairs']).toBe('Standard repairs.');
  });

  it('keeps the street out until the tenant has paid', () => {
    expect(textOf(terms)['The home']).toBe('Flat in Akure South, Ondo. The full address is added when the tenant pays. Standard home.');
    expect(textOf(terms, true)['The home']).toContain('Address: 14 Oluwatuyi Street, Akure South, Ondo.');
  });

  it('says so when there are no fees, no caution fee and no rules', () => {
    const t = textOf({ ...terms, fees: [], cautionKobo: 0, rules: [], months: 6 });
    expect(t['Rent and fees']).toContain('for 6 months. The landlord charges no other fees.');
    expect(t['Caution fee']).toContain('This home has no caution fee.');
    expect(t['House rules']).toContain('The landlord has set no extra rules.');
  });

  it('shows the standard wording alone, in order, one paragraph per line', () => {
    const s = standardSections({ ...wording, home: 'One.\n\n Two. ' });
    expect(s.map((x) => x.title)).toEqual(AGREEMENT_PARTS.map((p) => p.title));
    expect(s[0].text).toEqual(['One.', 'Two.']);
  });

  it('adds a page for a renewed year', () => {
    expect(pageSection({ bookingId: 'b', from: '2028-01-01', to: '2028-12-31', rentKobo: 60_000_000, agreedAt: null }, 12)).toEqual({
      title: '2028 page',
      text: ['The tenancy continues from 1 January 2028 to 31 December 2028.', 'The rent is ₦600,000 for the year.', 'Everything else stays the same.'],
    });
  });

  it("puts the landlord's choices in plain words", () => {
    expect(houseRules(null)).toEqual([]);
    expect(houseRules({ smokingAllowed: 'no', petsAllowed: 'negotiable', musicalInstruments: 'yes', couplesAllowed: 'yes', additionalRules: 'quiet after 10pm.' } as any)).toEqual(['No smoking', 'Pets by agreement', 'Quiet after 10pm']);
  });
});

describe("The landlord's fees", () => {
  it('leaves out included fees and holds a refundable damage fee as the caution fee', () => {
    const rc: any = { hasDamageFee: true, damageType: 'refundable', damageFee: '55000', electricityType: 'separate', electricityFee: '12000', electricityFrequency: 'yearly', electricityCalculation: 'estimate', waterType: 'included', waterFee: '9000', customFees: [{ name: 'Cleaning', type: 'separate', amount: '3000.50', frequency: 'once' }] };
    expect(homeFees(rc)).toEqual({
      fees: [
        { name: 'Cleaning', kobo: 300_050, frequency: 'once', estimate: false },
        { name: 'Electricity', kobo: 1_200_000, frequency: 'yearly', estimate: true },
      ],
      cautionKobo: 5_500_000,
    });
  });

  it('counts a damage fee that is kept as a fee', () => {
    expect(homeFees({ hasDamageFee: true, damageType: 'non_refundable', damageFee: '20000' } as any)).toEqual({ fees: [{ name: 'Damage fee', kobo: 2_000_000, frequency: null, estimate: false }], cautionKobo: 0 });
    expect(homeFees(null)).toEqual({ fees: [], cautionKobo: 0 });
  });
});
