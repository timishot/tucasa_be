/** What we keep: "RC 1234567", or BN for a business name and IT for a trust. */
export const CAC_NUMBER = /^(RC|BN|IT) \d{4,8}$/;

/** "rc1234567" and "RC-1,234,567" are the same number. Null when it can't be one. */
export function cacNumber(typed: string): string | null {
  const [, kind, digits] = /^(RC|BN|IT)(\d{4,8})$/.exec(typed.toUpperCase().replace(/[^A-Z0-9]/g, '')) ?? [];
  return kind ? `${kind} ${digits}` : null;
}
