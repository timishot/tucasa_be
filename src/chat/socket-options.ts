import type { IncomingMessage } from 'node:http';
import { corsOrigin, getAllowedOrigins } from '@/config/origins.config';

/** Bigger than any message or call detail the website sends. */
const MOST_BYTES = 100_000;

/** CORS doesn't cover sockets, so a page that isn't ours is turned away here, before it can use the person's log-in. */
export function allowRequest({ headers }: Pick<IncomingMessage, 'headers'>, done: (err: string | null, ok: boolean) => void) {
  const { origin, host } = headers;
  done(null, !origin || getAllowedOrigins().includes(origin.replace(/\/+$/, '')) || origin === `https://${host}` || origin === `http://${host}`);
}

/** Chat and calls share one connection, so they share these too. */
export const CHAT_SOCKET = {
  cors: { origin: corsOrigin, credentials: true, methods: ['GET', 'POST'] },
  namespace: 'chat',
  transports: ['websocket' as const, 'polling' as const],
  maxHttpBufferSize: MOST_BYTES,
  allowRequest,
};
