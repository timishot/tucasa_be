import { matches, tripMinutes, type HomeToMatch } from './search-match';
import { cityName } from './cities';
import { alertText, searchName } from './search-words';

const gate = { latitude: 7.295, longitude: 5.145 };
const home = (h: Partial<HomeToMatch> = {}): HomeToMatch => ({
  address: '5 Oba Road, Akure',
  street: null,
  lga: 'Akure South',
  state: 'Ondo',
  listingType: 'self_contain',
  price: '380000.00',
  latitude: 7.3,
  longitude: 5.15,
  beds: 1,
  furnished: false,
  ...h,
});
const want = (w = {}) => ({ place: null, latitude: null, longitude: null, listingType: null, maxPrice: null, minBeds: null, furnished: false, travelMode: null, travelMinutes: null, ...w });

describe('matches', () => {
  it('takes any home when nothing was asked for', () => expect(matches(home(), want())).toBe(true));

  it('checks price, kind, beds and furniture', () => {
    expect(matches(home(), want({ maxPrice: 400000, listingType: 'self_contain', minBeds: 1 }))).toBe(true);
    expect(matches(home(), want({ maxPrice: 300000 }))).toBe(false);
    expect(matches(home({ price: null }), want({ maxPrice: 300000 }))).toBe(false);
    expect(matches(home(), want({ listingType: 'studio' }))).toBe(false);
    expect(matches(home(), want({ minBeds: 2 }))).toBe(false);
    expect(matches(home(), want({ furnished: true }))).toBe(false);
  });

  it('finds the place by name, or nearby on the map', () => {
    expect(matches(home(), want({ place: 'akure' }))).toBe(true);
    expect(matches(home(), want({ place: 'FUTA South Gate' }))).toBe(false);
    expect(matches(home(), want({ place: 'FUTA South Gate', ...gate }))).toBe(true);
    expect(matches(home({ latitude: 6.5, longitude: 3.4 }), want({ place: 'FUTA South Gate', ...gate }))).toBe(false);
  });

  it('keeps to the travel time, even when the name matches', () => {
    const walk = tripMinutes(gate, { latitude: 7.3, longitude: 5.15 }, 'walk');
    expect(walk).toBe(13);
    expect(matches(home(), want({ place: 'akure', ...gate, travelMode: 'walk', travelMinutes: 15 }))).toBe(true);
    expect(matches(home(), want({ place: 'akure', ...gate, travelMode: 'walk', travelMinutes: 10 }))).toBe(false);
    expect(matches(home({ latitude: null }), want({ place: 'akure', ...gate, travelMode: 'walk', travelMinutes: 45 }))).toBe(false);
  });
});

describe('words', () => {
  const s = { listingType: 'self_contain', place: 'FUTA South Gate' } as any;
  const h = { id: '1', listingType: 'self_contain', lga: 'Akure South', price: '380000' };
  it('names the search and the home', () => {
    expect(searchName(s)).toBe('Self-contained near FUTA South Gate');
    expect(searchName({ listingType: null, place: null })).toBe('Homes');
    expect(alertText(s, [h])).toBe('New on TuCasa: Self-contained in Akure South, ₦380,000 a year. It matches your search, Self-contained near FUTA South Gate.');
    expect(alertText(s, [h, h, h])).toBe('3 new homes match your search, Self-contained near FUTA South Gate.');
  });
  it('writes a city the same way each time', () => {
    expect(cityName(' ILORIN ')).toBe('Ilorin');
    expect(cityName('ile-ife')).toBe('Ile-Ife');
    expect(cityName('port  harcourt')).toBe('Port Harcourt');
  });
});
