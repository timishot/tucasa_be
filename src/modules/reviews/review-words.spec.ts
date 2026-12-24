import { average, firstNameAndInitial, scoresOf, whenReviewed } from './review-words';

const on = (d: string) => new Date(`${d}T12:00:00`);

describe('review words', () => {
  it.each([
    ['2026-01-10', '2026-01-20', 'After moving in'],
    ['2026-01-10', '2026-02-10', 'After the first month'],
    ['2026-01-10', '2026-12-09', 'After 10 months'],
    ['2025-01-10', '2026-01-10', 'After a year'],
  ])('moved in %s, reviewed %s: %s', (a, b, words) => expect(whenReviewed('month', on(a), on(b))).toBe(words));

  it("counts a year's review as a full year, though it opens two weeks early", () => {
    expect(whenReviewed('year', on('2026-01-10'), on('2026-12-28'))).toBe('After a year');
    expect(whenReviewed('year', on('2026-01-10'), on('2026-05-10'))).toBe('After 4 months');
  });

  it('says a visit was a visit', () => expect(whenReviewed('visit', on('2027-01-10'), on('2026-12-28'))).toBe('After a visit'));

  it('never shows a full surname', () => {
    expect(firstNameAndInitial({ firstName: 'Tolu', lastName: 'Adeyemi' })).toBe('Tolu A.');
    expect(firstNameAndInitial(undefined)).toBe('Tenant');
  });

  it('averages to one decimal, and leaves out what was not asked', () => {
    expect(average([5, 4, 5])).toBe(4.7);
    expect(average([5, null])).toBe(5);
    expect(average([])).toBeNull();
  });

  it('counts a missed visit as 1 for coming on time, and nothing else', () => {
    const r = { rating: 5, accuracy: 5, responsiveness: 5, punctuality: 5, repairs: null };
    expect(scoresOf([r], 1)).toEqual({ rating: 5, count: 1, scores: { accuracy: 5, punctuality: 3, repairs: null, responsiveness: 5 } });
  });
});
