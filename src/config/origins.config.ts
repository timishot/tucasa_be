// One place for the browser origins and cookie domain the API trusts.
//
// HTTP CORS (main.ts), better-auth's trustedOrigins and cookie domain
// (lib/auth.ts) and the chat socket CORS (chat-gateway.ts) all read from
// here, so they can't drift apart again.
//
// Production must set:
//   APP_ORIGINS    comma-separated, e.g.
//                  https://tucasa.com,https://www.tucasa.com,https://admin.tucasa.com,
//                  https://agent.tucasa.com
//   COOKIE_DOMAIN  e.g. .tucasa.com (shared by the site and admin subdomain)
//   COOKIE_PREFIX  its own name for the sign-in cookies, e.g. tucasa. The browser also
//                  sends production's cookies to dev.<the same domain>, so with one name
//                  each site could read the other's. The website needs the same value.
// In development they are optional and extend the local defaults below.
//
// Optional: COOKIE_SAME_SITE (lax | strict | none, default lax).
//
// Read lazily (functions, not constants): .env is loaded by ConfigModule
// after this file is imported.

const DEV_ORIGINS = [
  'https://dev.tucasa.local',
  'https://admin.dev.tucasa.local',
  'https://agent.dev.tucasa.local',
  'http://localhost',
  'http://localhost:3000',
  'http://admin.localhost',
  'http://admin.localhost:3000',
  'http://agent.localhost',
  'http://agent.localhost:3000',
  // Kept from the previous better-auth list (tunnels / shared dev hosts).
  'https://plasticly-spherelike-kaitlyn.ngrok-free.dev',
  'https://dev.tucasa.me',
  'https://www.dev.tucasa.me',
];

const DEV_COOKIE_DOMAIN = '.dev.tucasa.local';

const isProduction = () => process.env.NODE_ENV === 'production';

const parseList = (value: string | undefined): string[] =>
  (value ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter(Boolean);

export function getAllowedOrigins(): string[] {
  const configured = parseList(process.env.APP_ORIGINS);
  if (isProduction()) {
    if (configured.length === 0) {
      throw new Error('APP_ORIGINS must be set in production');
    }
    return configured;
  }
  return Array.from(new Set([...DEV_ORIGINS, ...configured]));
}

export function getCookieDomain(): string {
  const configured = process.env.COOKIE_DOMAIN?.trim();
  if (configured) return configured;
  if (isProduction()) {
    throw new Error('COOKIE_DOMAIN must be set in production');
  }
  return DEV_COOKIE_DOMAIN;
}

/** The start of every sign-in cookie's name. The website's COOKIE_PREFIX must match. */
export const getCookiePrefix = (): string => process.env.COOKIE_PREFIX?.trim() || 'better-auth';

/**
 * SameSite for auth cookies. 'lax' (default) keeps them off requests made
 * by other websites. Set COOKIE_SAME_SITE=none only when the frontend runs
 * on a different registrable domain from the API.
 */
export function getCookieSameSite(): 'lax' | 'strict' | 'none' {
  const value = process.env.COOKIE_SAME_SITE?.trim().toLowerCase();
  if (value === 'none' || value === 'strict') return value;
  return 'lax';
}

/** CORS origin callback (Express / socket.io): allow listed origins only. */
export function corsOrigin(
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void,
): void {
  // Requests without an Origin header (server-to-server, curl, webhooks)
  // aren't subject to CORS.
  if (!origin) return callback(null, true);
  callback(null, getAllowedOrigins().includes(origin.replace(/\/+$/, '')));
}
