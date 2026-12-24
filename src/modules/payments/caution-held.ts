// modules/payments/caution-held.ts: how much of a tenant's caution fee TuCasa still holds.
import type { EntityManager } from 'typeorm';

/** This paid year and every one before it in the same home. */
export async function stayBookingIds(em: EntityManager, bookingId: string): Promise<string[]> {
  const rows: { id: string }[] = await em.query(
    `WITH RECURSIVE stay AS (
       SELECT id, "renewedFromId" FROM bookings WHERE id = $1
       UNION SELECT b.id, b."renewedFromId" FROM bookings b JOIN stay s ON b.id = s."renewedFromId"
     )
     SELECT id FROM stay`,
    [bookingId],
  );
  return rows.map((r) => r.id);
}

/** Kobo. It's paid once, with the first year, and carries over when they renew. */
export async function cautionHeldKobo(em: EntityManager, bookingId: string): Promise<number> {
  const [row] = await em.query(
    `SELECT COALESCE(SUM(a."amountKobo"), 0) AS held
     FROM payment_allocations a
     JOIN payments p ON p.id = a."paymentId"
     WHERE a."bookingId" = ANY($1::uuid[])
       AND a.type = 'CAUTION_FEE' AND a."beneficiaryType" = 'TENANT' AND a.status = 'HELD' AND p.status = 'SUCCESS'`,
    [await stayBookingIds(em, bookingId)],
  );
  return Number(row.held);
}
