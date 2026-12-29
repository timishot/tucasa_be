// modules/properties/home-address.ts: when a home's address becomes a different place.
import type { Property } from '@entities/property/property.entity';
import { tidyAddress as tidy } from './blocked-address';

const PARTS = ['address', 'street', 'flat', 'lga', 'state', 'zipCode'] as const;
export type Address = Pick<Property, (typeof PARTS)[number]>;

/** The words between the commas, wherever each was typed, so a tidier way of writing the same address isn't a new one. */
const lines = (a: Address) => [...new Set([a.address, a.street, a.lga, a.state?.replace(/ state$/i, '')].flatMap((s) => (s ?? '').split(',').map(tidy)).filter(Boolean))].sort().join('|');
const flat = (a: Address) => tidy(a.flat).replace(/^(flat|room) /, '');

/** The whole address after these changes, or null while it's still the same place. */
export function newAddressOf(home: Address, changes: Partial<Address>): Address | null {
  const next = Object.fromEntries(PARTS.map((k) => [k, changes[k] === undefined ? (home[k] ?? null) : changes[k]])) as unknown as Address;
  return lines(home) === lines(next) && flat(home) === flat(next) ? null : next;
}

/** The changes without the address in them. */
export const withoutAddress = <T extends object>(changes: T): T => Object.fromEntries(Object.entries(changes).filter(([k]) => !(PARTS as readonly string[]).includes(k))) as T;
