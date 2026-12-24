// modules/notifications/notification-words.ts: how homes, times and choices read in notifications.
const KIND: Record<string, string> = {
  house: 'house',
  apartment: 'flat',
  duplex: 'duplex',
  terrace: 'terrace',
  bungalow: 'bungalow',
  studio: 'studio',
  self_contain: 'self-contained',
  mini_flat: 'mini flat',
  room: 'room',
  hostel_room: 'hostel room',
};

/** Its title, or "the flat in Yaba". Never the street: tenants only get that once they've paid. */
export function theHome(p?: { title?: string | null; listingType?: string | null; lga?: string | null } | null): string {
  if (p?.title) return p.title;
  const kind = (p?.listingType && KIND[p.listingType]) || 'home';
  return `the ${kind}${p?.lga ? ` in ${p.lga}` : ''}`;
}

/** Its title, or "Flat in Yaba": how staff see a home named. */
export function homeName(p?: { title?: string | null; listingType?: string | null; lga?: string | null } | null): string {
  return p?.title || capital(theHome(p).replace(/^the /, ''));
}

const DAY = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short' });
// h12, because with hour12 some versions of Node write noon as 0:00pm and midnight as 0:00am.
const TIME = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Lagos', hour: 'numeric', minute: '2-digit', hourCycle: 'h12' });

/** "Wed 17 Dec, 10:20am", in Nigerian time wherever the server is. */
export const whenInLagos = (d: Date) => `${DAY.format(d).replace(',', '')}, ${TIME.format(d).replace(' ', '').toLowerCase()}`;

export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** The switches on the notification settings page that cover something we send. */
export type NoticeSetting = 'requestAnswered' | 'newMessage' | 'savedHomeChanged' | 'paymentReminder' | 'reviewReminder';

export type Channel = 'email' | 'sms' | 'app';

/** What people get before they choose; the settings page shows the same. */
const DEFAULTS: Record<NoticeSetting, Record<Channel, boolean>> = {
  requestAnswered: { email: true, sms: true, app: true },
  newMessage: { email: false, sms: false, app: true },
  savedHomeChanged: { email: true, sms: false, app: true },
  paymentReminder: { email: true, sms: true, app: true },
  reviewReminder: { email: true, sms: false, app: true },
};

/** Whether they want this notice this way. Things with no switch always go. */
export function wants(savedPrefs: string | null | undefined, setting: NoticeSetting | undefined, channel: Channel): boolean {
  if (!setting) return true;
  try {
    return JSON.parse(savedPrefs || '{}')?.[setting]?.[channel] ?? DEFAULTS[setting][channel];
  } catch {
    return DEFAULTS[setting][channel];
  }
}

/** The first sentence, short enough for an inbox. */
export function noticeSubject({ text, fromName }: { text: string; fromName?: string | null }): string {
  const first = text.split(/(?<=[.?!])\s/)[0].replace(/\.$/, '');
  const short = first.length > 90 ? `${first.slice(0, 87).trimEnd()}...` : first;
  return fromName && !short.startsWith(fromName) ? `${fromName}: ${short}` : short;
}
