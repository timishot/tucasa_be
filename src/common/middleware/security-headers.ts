import type { NextFunction, Request, Response } from 'express';

const HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-site',
};
/** Production only. Answers are data, never pages, so they load nothing. In development the API guide is a page. */
const LIVE = {
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Strict-Transport-Security': 'max-age=31536000',
};

/** Tells browsers to treat every answer as plain data. */
export function securityHeaders(_req: Request, res: Pick<Response, 'setHeader'>, next: NextFunction) {
  const all = process.env.NODE_ENV === 'production' ? { ...HEADERS, ...LIVE } : HEADERS;
  for (const [name, value] of Object.entries(all)) res.setHeader(name, value);
  next();
}
