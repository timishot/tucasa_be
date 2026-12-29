// modules/properties/blocked-address.ts: places TuCasa has removed for good and won't list again.
import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { Property } from '@entities/property/property.entity';

type Where = Pick<Property, 'address' | 'street' | 'flat' | 'state'>;

/** Small letters, whole words, no punctuation. */
export const tidyAddress = (s?: string | null) => (s ?? '').toLowerCase().replace(/\bst\b/g, 'street').replace(/\brd\b/g, 'road').replace(/[^a-z0-9]+/g, ' ').trim();

/** "14 oluwatuyi street|flat 3|ondo", so the same place is caught however it's typed. */
export function addressKey(h: Where): string {
  return [h.street || h.address, h.flat, h.state?.replace(/ state$/i, '')].map(tidyAddress).join('|');
}

export async function assertNotBlocked(em: EntityManager, home: Where): Promise<void> {
  const [row] = await em.query(`SELECT 1 FROM "blocked_addresses" WHERE "address" = $1 LIMIT 1`, [addressKey(home)]);
  if (row) throw new ConflictException({ code: 'ADDRESS_BLOCKED', message: "TuCasa removed a home at this address, so it can't be listed again. Write to us if you think that's a mistake." });
}
