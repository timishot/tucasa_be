import { requestLimit } from './request-limit';
import { securityHeaders } from './security-headers';

const send = (limit: ReturnType<typeof requestLimit>, ip: string, method = 'GET', path = '/homes') => {
  const res = { headers: {} as Record<string, string>, code: 200, setHeader(k: string, v: string) { this.headers[k] = v; }, status(c: number) { this.code = c; return this; }, json() { return this; } };
  const next = jest.fn();
  limit({ ip, method, path } as never, res as never, next);
  return { code: res.code, headers: res.headers, passed: next.mock.calls.length === 1 };
};

describe('requestLimit', () => {
  let time = 0;
  const make = () => requestLimit({ reads: 3, changes: 1 }, () => time);

  it('stops an address over the limit, says how long to wait, and lets it back in after a minute', () => {
    const limit = make();
    for (let i = 0; i < 3; i++) expect(send(limit, '102.89.1.1').passed).toBe(true);
    time += 20_000;
    expect(send(limit, '102.89.1.1')).toMatchObject({ code: 429, passed: false, headers: { 'Retry-After': '40', 'X-Retry-After': '40' } });
    expect(send(limit, '102.89.1.2').passed).toBe(true);
    time += 40_000;
    expect(send(limit, '102.89.1.1').passed).toBe(true);
  });

  it('counts changes apart from reads', () => {
    const limit = make();
    expect(send(limit, '102.89.1.1', 'POST').passed).toBe(true);
    expect(send(limit, '102.89.1.1', 'DELETE').passed).toBe(false);
    expect(send(limit, '102.89.1.1').passed).toBe(true);
  });

  it.each(['127.0.0.1', '::1', '172.18.0.4', '::ffff:10.0.0.5', '192.168.1.9', 'fd00::1'])('never limits our own network (%s)', (ip) => {
    const limit = make();
    for (let i = 0; i < 9; i++) expect(send(limit, ip).passed).toBe(true);
  });

  it('never turns away a payment or a browser asking first', () => {
    const limit = make();
    for (let i = 0; i < 9; i++) {
      expect(send(limit, '52.31.139.75', 'POST', '/payments/webhooks/paystack').passed).toBe(true);
      expect(send(limit, '102.89.1.1', 'OPTIONS').passed).toBe(true);
    }
  });

  it('counts one block of IPv6 addresses together', () => {
    const limit = make();
    for (const ip of ['2c0f:f5c0:1:2::1', '2c0f:f5c0:1:2:9:9:9:9', '2c0f:f5c0:0001:2::3']) expect(send(limit, ip).passed).toBe(true);
    expect(send(limit, '2c0f:f5c0:1:2::4').passed).toBe(false);
    expect(send(limit, '2c0f:f5c0:1:3::1').passed).toBe(true);
  });
});

describe('securityHeaders', () => {
  const was = process.env.NODE_ENV;
  afterEach(() => void (process.env.NODE_ENV = was));
  const headers = (env: string) => {
    process.env.NODE_ENV = env;
    const set = jest.fn();
    securityHeaders({} as never, { setHeader: set } as never, jest.fn());
    return Object.fromEntries(set.mock.calls);
  };

  it('is strictest in production, and leaves the API guide working in development', () => {
    expect(headers('production')).toMatchObject({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Content-Security-Policy': expect.stringContaining("default-src 'none'") });
    expect(headers('development')).not.toHaveProperty('Content-Security-Policy');
  });
});
