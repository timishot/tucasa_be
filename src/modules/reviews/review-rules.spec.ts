import { stayReviewDue, visitReviewDue } from './review-rules';

const at = (d: string) => new Date(`${d}T10:00:00+01:00`);
const stay = { from: '2026-01-31', to: '2027-01-30', renewed: false };

describe('when a tenant can review', () => {
  it.each([
    ['2026-02-27', null],
    ['2026-02-28', 'month'],
    ['2027-01-15', 'month'],
    ['2027-01-16', 'year'],
    ['2028-01-01', 'year'],
  ])('a year from 31 January, on %s: %s', (day, kind) => expect(stayReviewDue(stay, at(day))).toBe(kind));

  it('a second year has no first month', () => expect(stayReviewDue({ ...stay, renewed: true }, at('2026-06-01'))).toBeNull());

  it('leaving early opens the last review the day after', () => {
    expect(stayReviewDue({ ...stay, leftOn: '2026-02-10' }, at('2026-02-10'))).toBeNull();
    expect(stayReviewDue({ ...stay, leftOn: '2026-02-10' }, at('2026-02-11'))).toBe('year');
  });

  it('a visit can be rated for 60 days', () => {
    expect(visitReviewDue(at('2026-03-01'), at('2026-02-28'))).toBe(false);
    expect(visitReviewDue(at('2026-03-01'), at('2026-04-30'))).toBe(true);
    expect(visitReviewDue(at('2026-03-01'), at('2026-05-01'))).toBe(false);
  });
});
