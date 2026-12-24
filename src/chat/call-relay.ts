import { createHmac } from 'node:crypto';

/** What a browser needs to connect a call. */
export type CallServers = { iceServers: { urls: string[]; username?: string; credential?: string }[]; iceTransportPolicy: 'all' | 'relay' };

const LASTS_SECONDS = 4 * 60 * 60;
const list = (v?: string) => (v ?? '').split(',').map((s) => s.trim()).filter(Boolean);

/**
 * Calls go from browser to browser. With a relay (any TURN server with a shared secret, such as
 * coturn) they work on every network and neither person can see the other's internet address.
 * Null when calling is switched off: CALLS_ON isn't set.
 */
export function callServers(userId: string, env: NodeJS.ProcessEnv = process.env, now = Date.now()): CallServers | null {
  if (env.CALLS_ON !== 'true') return null;
  const stun = list(env.CALL_STUN_URLS);
  const turn = list(env.CALL_TURN_URLS);
  const secret = env.CALL_TURN_SECRET;
  const relay = turn.length > 0 && !!secret;
  // The usual short-lived TURN login: "expiry:who", signed with the shared secret.
  const username = `${Math.floor(now / 1000) + LASTS_SECONDS}:${userId}`;
  return {
    iceServers: [
      ...(stun.length ? [{ urls: stun }] : []),
      ...(relay ? [{ urls: turn, username, credential: createHmac('sha1', secret).update(username).digest('base64') }] : []),
    ],
    iceTransportPolicy: relay ? 'relay' : 'all',
  };
}
