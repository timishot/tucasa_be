import type { IdentityDocument, IdentityReason, IdentitySide } from '@entities/auth/identity-check.entity';

/** Which photos each ID needs. */
export const SIDES_NEEDED: Record<IdentityDocument, IdentitySide[]> = {
  national_id: ['front'],
  passport: ['front'],
  driver_license: ['front', 'back'],
};

export const DOCUMENT_LABEL: Record<IdentityDocument, string> = {
  national_id: 'NIN slip',
  passport: 'International passport',
  driver_license: "Driver's licence",
};

/** Turned down for something on the account, not the photo. */
export const ACCOUNT_REASONS: IdentityReason[] = ['name_mismatch', 'birthday_mismatch'];

/** The reason a tenant reads when their ID is turned down. */
export function reasonText(code: IdentityReason, about: { accountName: string; nameOnId?: string; note?: string }): string {
  switch (code) {
    case 'unreadable':
      return "The photo is hard to read, so we couldn't check your details. Take it again in good light, with all four corners in the photo.";
    case 'name_mismatch':
      return `Your ID says ${about.nameOnId?.trim()}, but your account says ${about.accountName}. The names have to match exactly. Change the name on your account to the one on your ID, then send it again.`;
    case 'birthday_mismatch':
      return "The date of birth on your ID isn't the one on your account. Change it on your account, then send your ID again.";
    case 'not_accepted':
      return "This isn't one of the IDs we can check. Use your NIN slip, international passport or driver's licence.";
    case 'expired':
      return 'This ID is out of date. Send one that is still valid, or use a different ID.';
    case 'other':
      return about.note?.trim() ?? '';
  }
}

export type MissingCheck = 'email' | 'phone' | 'id';

/** What stops a tenant from going on, in one plain sentence. */
export function blockedMessage(missing: MissingCheck[], idBeingChecked: boolean, doing: string): string {
  if (missing.length === 1 && missing[0] === 'id' && idBeingChecked)
    return `We're still checking your ID. You can ${doing} once it's done.`;
  const names = { email: 'email', phone: 'phone', id: 'ID' };
  const list = missing.map((m) => names[m]);
  const joined = list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0];
  return `Confirm your ${joined} before you ${doing}.`;
}
