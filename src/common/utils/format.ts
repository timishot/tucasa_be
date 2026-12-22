// common/utils/format.ts: how money and people read in emails and messages.

/** 68700000 kobo → "₦687,000" */
export const nairaFromKobo = (kobo: number) =>
  new Intl.NumberFormat('en-NG', {
    style: 'currency',
    currency: 'NGN',
    maximumFractionDigits: 0,
  }).format(kobo / 100);

type Named = { firstName?: string | null; lastName?: string | null; name?: string | null };

/** "Ada Okafor", or null when we don't know. */
export const personName = (u?: Named | null): string | null =>
  ([u?.firstName, u?.lastName].filter(Boolean).join(' ') || u?.name || '').trim() || null;
