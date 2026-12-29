import { createHmac, randomUUID } from 'node:crypto';
import { getCookiePrefix, getCookieSameSite } from '@/config/origins.config';

/**
 * A cookie for browsers someone has fully logged in from. It holds a random id and a stamp for each
 * account, so wrong passwords typed elsewhere don't make the owner wait here. It can't log anyone in.
 */
const MOST_ACCOUNTS = 5;
const A_YEAR = 365 * 24 * 60 * 60;

// "__Host-" means only the API itself can set it, not another address on the same domain.
const cookieName = () => `__Host-${getCookiePrefix()}.known_device`;
const stampOf = (secret: string, id: string, email: string) =>
  createHmac('sha256', secret).update(`known-device:${id}:${email.trim().toLowerCase()}`).digest('hex').slice(0, 32);

function read(headers: Headers | undefined): { id: string; stamps: string[] } | null {
  const start = `${cookieName()}=`;
  const value = headers?.get('cookie')?.split(/; */).find((c) => c.startsWith(start))?.slice(start.length);
  if (!value || !/^[0-9a-f-]{36}(\.[0-9a-f]{32}){1,5}$/.test(value)) return null;
  const [id, ...stamps] = value.split('.');
  return { id, stamps };
}

/** This browser's id if the owner of this email has logged in from it, or null. */
export function knownDevice(headers: Headers | undefined, secret: string, email: string): string | null {
  const device = read(headers);
  return device?.stamps.includes(stampOf(secret, device.id, email)) ? device.id : null;
}

/** Call once someone is fully logged in. */
export function rememberDevice(ctx: any, secret: string, email: string) {
  const headers = ctx.request?.headers;
  if (knownDevice(headers, secret, email)) return;
  const old = read(headers);
  const id = old?.id ?? randomUUID();
  const stamps = [stampOf(secret, id, email), ...(old?.stamps ?? [])].slice(0, MOST_ACCOUNTS);
  ctx.setCookie(cookieName(), [id, ...stamps].join('.'), { path: '/', maxAge: A_YEAR, httpOnly: true, secure: true, sameSite: getCookieSameSite() });
}
