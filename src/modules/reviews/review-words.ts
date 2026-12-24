import type { Review } from '@entities/review/review.entity';

type Score = 'rating' | 'accuracy' | 'responsiveness' | 'punctuality' | 'repairs';

/** To one decimal, or null when there's nothing to average. Reviews that weren't asked for this score are left out. */
export function average(scores: (number | null | undefined)[]): number | null {
  const given = scores.filter((s): s is number => typeof s === 'number');
  return given.length ? Math.round((given.reduce((sum, s) => sum + s, 0) / given.length) * 10) / 10 : null;
}

/** A landlord's scores across all their homes. Each visit nobody came to show counts as 1 out of 5 for coming on time. */
export function scoresOf(rows: Pick<Review, Score>[], missedVisits: number) {
  return {
    rating: average(rows.map((r) => r.rating)),
    count: rows.length,
    scores: {
      accuracy: average(rows.map((r) => r.accuracy)),
      punctuality: average([...rows.map((r) => r.punctuality), ...Array<number>(missedVisits).fill(1)]),
      repairs: average(rows.map((r) => r.repairs)),
      responsiveness: average(rows.map((r) => r.responsiveness)),
    },
  };
}

/** "Tolu A.": all that others see of a reviewer's name. */
export const firstNameAndInitial = (p?: { firstName?: string | null; lastName?: string | null } | null) =>
  [p?.firstName, p?.lastName?.[0] ? `${p.lastName[0]}.` : ''].filter(Boolean).join(' ') || 'Tenant';

/** When they wrote it: "After a visit", "After a year", "After 3 months". */
export function whenReviewed(kind: Review['kind'], movedIn: Date | string | null | undefined, reviewed: Date) {
  if (kind === 'visit') return 'After a visit';
  if (!movedIn) return kind === 'year' ? 'After a year' : 'After moving in';
  const from = new Date(movedIn);
  let months = (reviewed.getFullYear() - from.getFullYear()) * 12 + reviewed.getMonth() - from.getMonth();
  if (reviewed.getDate() < from.getDate()) months -= 1;
  // The year's review opens two weeks early.
  if (kind === 'year' && months % 12 === 11) months += 1;
  if (months < 1) return 'After moving in';
  if (months === 1) return 'After the first month';
  if (months < 12) return `After ${months} months`;
  const years = Math.floor(months / 12);
  return years === 1 ? 'After a year' : `After ${years} years`;
}
