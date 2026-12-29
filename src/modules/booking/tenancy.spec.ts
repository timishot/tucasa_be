import { daysBetween, endOfDay, nextStay, startOfDay, stayFrom, stayOf, todayInLagos } from './tenancy';

describe('the dates of a stay', () => {
  it('ends the day before the same day next year', () => {
    expect(stayFrom('2027-01-01', 12)).toEqual({ from: '2027-01-01', to: '2027-12-31' });
    expect(stayFrom('2026-12-20', 12)).toEqual({ from: '2026-12-20', to: '2027-12-19' });
  });
  it('stays inside short months and leap years', () => {
    expect(stayFrom('2027-08-31', 6).to).toBe('2028-02-28');
    expect(stayFrom('2028-02-29', 12).to).toBe('2029-02-27');
  });
  it('starts the next year the day after, with no gap', () => {
    const b = { moveInDate: '2026-12-20' as unknown as Date, property: { period: null } };
    expect(nextStay(b)).toEqual({ from: '2027-12-20', to: '2028-12-19' });
  });
  it('counts days in Nigerian time', () => {
    expect(todayInLagos(new Date('2027-12-31T23:30:00Z'))).toBe('2028-01-01');
    expect(startOfDay('2028-01-01').toISOString()).toBe('2027-12-31T23:00:00.000Z');
    expect(endOfDay('2027-12-31').toISOString()).toBe('2027-12-31T22:59:59.999Z');
    expect(daysBetween('2027-12-01', '2027-12-31')).toBe(30);
  });
});

describe('A paid stay', () => {
  it('keeps its own length when the home is later let for longer or shorter', () => {
    const paid = { moveInDate: '2026-12-20' as any, stayMonths: 12, property: { period: 1 } };
    expect(stayOf(paid)).toEqual({ from: '2026-12-20', to: '2027-12-19' });
    expect(nextStay(paid)).toEqual({ from: '2027-12-20', to: '2028-12-19' });
  });
});
