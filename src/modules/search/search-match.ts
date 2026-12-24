// modules/search/search-match.ts: whether a home fits a saved search. Searching works the same way
// (home-search.service.ts, and lib/geo on the website), so an alert never brings a home the search itself wouldn't show.
import type { SavedSearch } from '@entities/search/saved-search.entity';
import type { TravelMode } from '@entities/search/saved-place.entity';
import { hasWords, wordsOf } from './place-words';

export type Point = { latitude: number; longitude: number };

/** Average speeds in km/h on Nigerian town roads, including stops. */
const SPEED: Record<TravelMode, number> = { walk: 4.8, keke: 18, bus: 15, car: 25 };
/** Roads aren't straight lines: a trip is about 1.3 times the distance as the crow flies. */
const ROAD = 1.3;
/** Homes this far from a searched place still count as "near" it. */
export const NEAR_KM = 15;

export function kmBetween(a: Point, b: Point): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLng = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

export const tripMinutes = (a: Point, b: Point, mode: TravelMode) => Math.max(1, Math.round(((kmBetween(a, b) * ROAD) / SPEED[mode]) * 60));

export interface HomeToMatch {
  title?: string | null;
  nearby?: { name: string }[] | null;
  address: string | null;
  street: string | null;
  lga: string | null;
  state: string | null;
  listingType: string | null;
  price: number | string | null;
  latitude: number | null;
  longitude: number | null;
  beds: number | null;
  furnished: boolean | null;
}

type Wanted = Pick<SavedSearch, 'place' | 'latitude' | 'longitude' | 'listingType' | 'maxPrice' | 'minBeds' | 'furnished' | 'travelMode' | 'travelMinutes'>;

const pointOf = (p: { latitude: number | null; longitude: number | null }): Point | null =>
  p.latitude == null || p.longitude == null ? null : { latitude: Number(p.latitude), longitude: Number(p.longitude) };

export function matches(home: HomeToMatch, want: Wanted): boolean {
  const price = Number(home.price);
  if (want.maxPrice && !(price > 0 && price <= want.maxPrice)) return false;
  if (want.listingType && home.listingType !== want.listingType) return false;
  if (want.minBeds && Number(home.beds ?? 0) < want.minBeds) return false;
  if (want.furnished && !home.furnished) return false;

  const from = pointOf(want);
  const at = pointOf(home);
  if (want.travelMode && want.travelMinutes) return !!from && !!at && tripMinutes(at, from, want.travelMode) <= want.travelMinutes;

  const place = wordsOf(want.place);
  if (!place.length && !from) return true;
  const named =
    !!place.length &&
    hasWords(` ${wordsOf([home.title, home.address, home.street, home.lga, home.state, ...(home.nearby ?? []).map((n) => n.name), home.listingType].join(' ')).join(' ')}`, place);
  return named || (!!from && !!at && kmBetween(from, at) <= NEAR_KM);
}
