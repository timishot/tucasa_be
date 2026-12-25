// modules/living/living-rules.ts: what it's like to live somewhere, with no database in it.

/** Best first, so a higher place in the list is worse. */
export const LIGHT = ['over18', '12to18', '6to12', 'under6'] as const;
export const RAIN = ['dry', 'street', 'compound', 'inside'] as const;
export const WATER = ['yes', 'most', 'no'] as const;
export const SAFE = ['yes', 'mostly', 'no'] as const;
/** A tenant may not have seen heavy rain there yet. */
export const NO_RAIN_YET = 'none';

export type Light = (typeof LIGHT)[number];
export type Rain = (typeof RAIN)[number];
export type Water = (typeof WATER)[number];
export type Safe = (typeof SAFE)[number];

/** What a landlord, or their agent, says about a home. */
export interface Living {
  light: Light | null;
  rain: Rain | null;
  water: Water | null;
  at: string;
}

/** What someone living close by told TuCasa at a visit. Null: there was no one to ask. */
export interface Neighbour {
  light: Light | null;
  rain: Rain | null;
}

export interface Answers {
  light?: string | null;
  rain?: string | null;
  water?: string | null;
  safe?: string | null;
}

/** What a landlord and a tenant are both asked. */
export const TOPICS = ['light', 'rain', 'water'] as const;
export type Topic = (typeof TOPICS)[number];
type Question = Topic | 'safe';

const SCALE: Record<Question, readonly string[]> = { light: LIGHT, rain: RAIN, water: WATER, safe: SAFE };

/** Fewer than this and a landlord could guess who answered. */
export const MIN_TENANTS = 3;
export const NEARBY_MINUTES = 10;
/** Older answers no longer count. */
export const MONTHS_KEPT = 12;

export const allAnswered = (l: Partial<Living> | null | undefined): boolean => TOPICS.every((t) => !!l?.[t]);

const place = (q: Question, a: string | null | undefined): number => (a ? SCALE[q].indexOf(a) : -1);

/**
 * The tenant found it worse than the landlord says. Better than promised is nobody's problem, and
 * one step on light, or water most days for every day, is only a matter of counting.
 */
export function clashes(topic: Topic, landlord: string | null | undefined, tenant: string | null | undefined): boolean {
  const [said, found] = [place(topic, landlord), place(topic, tenant)];
  if (said < 0 || found < 0) return false;
  return found - said >= (topic === 'rain' ? 1 : topic === 'light' ? 2 : said === 0 ? 2 : 1);
}

export interface Together {
  answer: string;
  /** How many said it. For light, everyone: it's the middle of what they said. */
  count: number;
  of: number;
}

/** What tenants say together. A tie goes to the worse answer. Null when too few answered. */
export function together(q: Question, answers: (string | null | undefined)[]): Together | null {
  const places = answers.map((a) => place(q, a)).filter((n) => n >= 0).sort((a, b) => a - b);
  if (places.length < MIN_TENANTS) return null;
  if (q === 'light') return { answer: LIGHT[places[Math.floor(places.length / 2)]], count: places.length, of: places.length };
  const counts = SCALE[q].map((_, n) => places.filter((p) => p === n).length);
  const most = counts.lastIndexOf(Math.max(...counts));
  return { answer: SCALE[q][most], count: counts[most], of: places.length };
}

/** How many feel safe after dark: "3 of 4". */
export function feelSafe(answers: (string | null | undefined)[]): { safe: number; mostly: number; of: number } | null {
  const all = answers.filter((a) => place('safe', a) >= 0);
  if (all.length < MIN_TENANTS) return null;
  return { safe: all.filter((a) => a === 'yes').length, mostly: all.filter((a) => a === 'mostly').length, of: all.length };
}

/** The checks at a visit that say something about living there. */
export const LIVING_CHECKS = [
  { key: 'marks', label: 'No water marks on the walls' },
  { key: 'drains', label: 'Drains are clear' },
  { key: 'gate', label: 'Gate locks' },
  { key: 'streetlight', label: 'Street light works' },
] as const;

const ABOUT: Record<Topic, string> = { light: 'light', rain: 'heavy rain', water: 'water' };
export const topicWords = (t: Topic): string => ABOUT[t];
