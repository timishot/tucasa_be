import { createHmac } from 'node:crypto';
import { callServers } from './call-relay';

const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;

describe('callServers', () => {
  it('is off until switched on', () => {
    expect(callServers('u', env({}))).toBeNull();
    expect(callServers('u', env({ CALLS_ON: 'false' }))).toBeNull();
  });
  it('connects directly without a relay', () => {
    expect(callServers('u', env({ CALLS_ON: 'true', CALL_STUN_URLS: 'stun:a, stun:b' }))).toEqual({ iceServers: [{ urls: ['stun:a', 'stun:b'] }], iceTransportPolicy: 'all' });
  });
  it('only uses the relay when there is one, with a login that runs out', () => {
    const s = callServers('u', env({ CALLS_ON: 'true', CALL_TURN_URLS: 'turn:r', CALL_TURN_SECRET: 'k' }), 1_000_000)!;
    expect(s.iceTransportPolicy).toBe('relay');
    expect(s.iceServers).toEqual([{ urls: ['turn:r'], username: '15400:u', credential: createHmac('sha1', 'k').update('15400:u').digest('base64') }]);
  });
  it('ignores a relay without its secret', () => {
    expect(callServers('u', env({ CALLS_ON: 'true', CALL_TURN_URLS: 'turn:r' }))).toEqual({ iceServers: [], iceTransportPolicy: 'all' });
  });
});
