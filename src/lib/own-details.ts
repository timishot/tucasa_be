import { symmetricDecrypt, symmetricEncrypt } from 'better-auth/crypto';
import { getCookiePrefix, getCookieSameSite } from '@/config/origins.config';

/** What someone typed about themselves before the emailed code proved the address is theirs. */
export interface OwnDetails {
  /** Already hashed. */
  password: string;
  /** Only from the sign-up form. */
  person?: Record<string, string | Date>;
}

const PERSON = ['name', 'firstName', 'lastName', 'dateOfBirth'];
const KEPT_FOR_SECONDS = 24 * 60 * 60;

// "__Host-" means only the API itself can set it, not another address on the same domain.
const cookieName = () => `__Host-${getCookiePrefix()}.own_details`;

/** Locked with the server's secret, so the browser holds it but can't read or change it. */
export async function ownDetails(ctx: any, signingUp: boolean): Promise<string> {
  const { email, password } = ctx.body;
  const person = Object.fromEntries(PERSON.filter((k) => typeof ctx.body[k] === 'string').map((k) => [k, ctx.body[k]]));
  const details: OwnDetails & { email: string } = {
    email: email.toLowerCase(),
    password: await ctx.context.password.hash(password),
    ...(signingUp && { person }),
  };
  return symmetricEncrypt({ key: ctx.context.secret, data: JSON.stringify(details) });
}

/** An empty value takes the cookie away. */
export const ownDetailsCookie = (value: string) =>
  `${cookieName()}=${value}; Path=/; Max-Age=${value ? KEPT_FOR_SECONDS : 0}; HttpOnly; Secure; SameSite=${getCookieSameSite()}`;

/** Null unless this browser typed a password for this same email. */
export async function readOwnDetails(headers: Headers | undefined, secret: string, email: string): Promise<OwnDetails | null> {
  const start = `${cookieName()}=`;
  const value = headers?.get('cookie')?.split(/; */).find((c) => c.startsWith(start))?.slice(start.length);
  if (!value) return null;
  try {
    const { email: typed, ...details } = JSON.parse(await symmetricDecrypt({ key: secret, data: value }));
    if (typed !== email.toLowerCase()) return null;
    if (details.person?.dateOfBirth) details.person.dateOfBirth = new Date(details.person.dateOfBirth);
    return details;
  } catch {
    return null;
  }
}
