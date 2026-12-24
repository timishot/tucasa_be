import { cityPct, everywherePct, homePct, type FeeTable } from './fee-rules';

const area = (name: string, state: string, wholeState = false) => ({ id: name.toLowerCase(), name, state, wholeState, places: [], paused: false, maxInspectionFee: 5000, openedAt: new Date() });
const table: FeeTable = {
  standard: 10,
  areas: [area('Lagos', 'Lagos', true), area('Akure', 'Ondo')],
  rules: [{ city: 'Akure', percent: 8, startsOn: '2027-01-01', endsOn: '2027-03-31' }],
};
const akure = { address: '14 Oluwatuyi Street, Akure', state: 'Ondo' };

describe('service fee', () => {
  it('uses the city rate only on the days it covers', () => {
    expect(homePct(table, akure, '2026-12-31')).toBe(10);
    expect(homePct(table, akure, '2027-01-01')).toBe(8);
    expect(homePct(table, akure, '2027-03-31')).toBe(8);
    expect(homePct(table, akure, '2027-04-01')).toBe(10);
    expect(homePct(table, { address: 'Yaba', state: 'Lagos' }, '2027-02-01')).toBe(10);
  });
  it("puts a home's own rate first", () => {
    expect(homePct(table, { ...akure, ownFeePct: 7 }, '2027-02-01')).toBe(7);
  });
  it('lets the newest rule win and falls back to everywhere', () => {
    const t = { ...table, rules: [{ city: null, percent: 9, startsOn: '2027-02-01', endsOn: null }, ...table.rules] };
    expect(everywherePct(t, '2027-02-02')).toBe(9);
    expect(cityPct(t, 'Lagos', '2027-02-02')).toBe(9);
    expect(cityPct(t, 'Akure', '2027-02-02')).toBe(8);
    expect(cityPct(t, 'Akure', '2027-05-01')).toBe(9);
  });
});
