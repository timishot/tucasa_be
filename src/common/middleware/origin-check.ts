import type { NextFunction, Request, Response } from 'express';
import { getAllowedOrigins } from '@/config/origins.config';

const READS = ['GET', 'HEAD', 'OPTIONS'];

/**
 * A browser says which page a change comes from. Only our own pages may make one, because the
 * browser adds the person's log-in by itself. Paystack, Twilio and other servers send no Origin.
 */
export function originCheck(req: Pick<Request, 'method' | 'headers'>, res: Response, next: NextFunction) {
  const { origin, host } = req.headers;
  if (READS.includes(req.method) || !origin || getAllowedOrigins().includes(origin) || origin === `https://${host}` || origin === `http://${host}`) return next();
  res.status(403).json({ statusCode: 403, code: 'ORIGIN_NOT_ALLOWED', message: "This request didn't come from TuCasa" });
}
