// modules/staff/zones.ts: which zone or open area an address is in, as plain functions.
export interface Address {
  address?: string | null;
  street?: string | null;
  lga?: string | null;
  state?: string | null;
}

interface Place {
  id: string;
  state: string;
  places: string[];
}

const plain = (s?: string | null) => (s ?? '').toLowerCase().replace(/[-,.]/g, ' ').replace(/\s+/g, ' ').trim();
const sameState = (home: Address, p: Place) => plain(home.state).replace(/ state$/, '') === plain(p.state);
const names = (home: Address) => ` ${plain([home.address, home.street, home.lga].filter(Boolean).join(' '))} `;
const mentions = (words: string, places: string[]) => places.some((x) => words.includes(` ${plain(x)} `));

/** A named place wins over "the rest of the state". */
export function zoneOf<Z extends Place & { restOfState: boolean }>(home: Address, zones: Z[]): Z | null {
  const inState = zones.filter((z) => sameState(home, z));
  const words = names(home);
  return inState.find((z) => mentions(words, z.places)) ?? inState.find((z) => z.restOfState) ?? null;
}

export function areaOf<A extends Place & { name: string; wholeState: boolean }>(home: Address, areas: A[]): A | null {
  const inState = areas.filter((a) => sameState(home, a));
  const words = names(home);
  return inState.find((a) => mentions(words, [a.name, ...a.places])) ?? inState.find((a) => a.wholeState) ?? null;
}
