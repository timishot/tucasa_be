// modules/search/search-words.ts: how a saved search and its new homes read in messages.
import type { SavedSearch } from '@entities/search/saved-search.entity';
import { capital, theHome } from '@/modules/notifications/notification-words';
import { nairaFromKobo } from '@/common/utils/format';

const KIND: Record<string, string> = {
  house: 'Houses',
  apartment: 'Flats',
  duplex: 'Duplexes',
  terrace: 'Terraces',
  bungalow: 'Bungalows',
  studio: 'Studios',
  self_contain: 'Self-contained',
  mini_flat: 'Mini flats',
  room: 'Rooms',
  hostel_room: 'Hostel rooms',
};

export const naira = (amount: number | string) => nairaFromKobo(Number(amount) * 100);

/** "Self-contained near FUTA South Gate" */
export const searchName = (s: Pick<SavedSearch, 'listingType' | 'place'>) =>
  `${(s.listingType && KIND[s.listingType]) || 'Homes'}${s.place ? ` near ${s.place}` : ''}`;

/** The search on the website, with its filters. */
export function searchPath(s: Pick<SavedSearch, 'id' | 'place'>): string {
  return `/tenant/search/${encodeURIComponent(s.place || 'all')}?saved=${s.id}`;
}

export interface NewHome {
  id: string;
  listingType: string | null;
  lga: string | null;
  price: number | string | null;
}

/** "Flat in Yaba, ₦700,000 a year" */
export const homeLine = (h: NewHome) => {
  const name = capital(theHome(h).replace(/^the /, ''));
  return Number(h.price) ? `${name}, ${naira(h.price!)} a year` : name;
};

/** The one line for the app and SMS. */
export function alertText(search: Pick<SavedSearch, 'listingType' | 'place'>, homes: NewHome[]): string {
  return homes.length === 1
    ? `New on TuCasa: ${homeLine(homes[0])}. It matches your search, ${searchName(search)}.`
    : `${homes.length} new homes match your search, ${searchName(search)}.`;
}
