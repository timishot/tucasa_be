import { BlockList, isIP } from 'node:net';
import type { NextFunction, Request, Response } from 'express';

const MINUTE = 60_000;
/** Wide, because many phones share one internet address. Log-ins, codes and uploads have their own, much lower limits. */
export const A_MINUTE = { reads: 1200, changes: 300 };
/** Addresses remembered at once, so the list can't fill the memory. */
const MOST = 20_000;

/** Our own network: the website's server asks for everyone at once, so it can't share one limit. */
const ours = new BlockList();
for (const [net, bits] of [['127.0.0.0', 8], ['10.0.0.0', 8], ['172.16.0.0', 12], ['192.168.0.0', 16]] as const) ours.addSubnet(net, bits, 'ipv4');
ours.addAddress('::1', 'ipv6');
ours.addSubnet('fc00::', 7, 'ipv6');

/** One home or phone has a whole block of IPv6 addresses, so they're counted by block. */
const placeOf = (ip: string) => {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1] ?? ip;
  if (isIP(v4) !== 6) return v4;
  const [front, back] = v4.toLowerCase().split('::');
  const start = front ? front.split(':') : [];
  const end = back ? back.split(':') : [];
  const all = back === undefined ? start : [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill('0'), ...end];
  return all.slice(0, 4).map((part) => parseInt(part, 16).toString(16)).join(':');
};
const isOurs = (ip: string) => {
  const v4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)?.[1] ?? ip;
  const kind = isIP(v4);
  return kind !== 0 && ours.check(v4, kind === 6 ? 'ipv6' : 'ipv4');
};

/** Stops one internet address from sending the server more than it could need. */
export function requestLimit(most = A_MINUTE, now = Date.now) {
  const counts = new Map<string, { count: number; until: number }>();
  return (req: Pick<Request, 'method' | 'ip' | 'path'>, res: Response, next: NextFunction) => {
    // Paystack signs what it sends, and a payment must never be turned away.
    if (!req.ip || isOurs(req.ip) || req.method === 'OPTIONS' || req.path.startsWith('/payments/webhooks/')) return next();
    const kind = req.method === 'GET' || req.method === 'HEAD' ? 'reads' : 'changes';
    const key = `${kind}|${placeOf(req.ip)}`;
    const at = now();
    let seen = counts.get(key);
    if (!seen || seen.until <= at) {
      counts.delete(key);
      counts.set(key, (seen = { count: 0, until: at + MINUTE }));
      if (counts.size > MOST) counts.delete(counts.keys().next().value!);
    }
    if (++seen.count <= most[kind]) return next();
    const wait = Math.max(1, Math.ceil((seen.until - at) / 1000));
    res.setHeader('Retry-After', String(wait));
    res.setHeader('X-Retry-After', String(wait));
    res.status(429).json({ statusCode: 429, code: 'TOO_MANY_REQUESTS', message: 'Too many requests. Try again in a minute.' });
  };
}
