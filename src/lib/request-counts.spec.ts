import { RequestCounts } from './request-counts';

const rule = { window: 10, max: 3 };
const NOW = new Date('2026-01-01T00:00:00Z').getTime();
const one = (key: string) => ({ key, count: 1, lastRequest: 0 });

describe('counting requests', () => {
  it('remembers a count', async () => {
    const counts = new RequestCounts();
    await counts.set('a', one('a'));
    await counts.set('a', { ...one('a'), count: 2 });
    expect(await counts.get('a')).toMatchObject({ count: 2 });
    expect(await counts.get('b')).toBeUndefined();
  });

  it('never grows past its limit, and drops the quietest first', async () => {
    const counts = new RequestCounts(3);
    for (const k of ['a', 'b', 'c', 'a', 'd']) await counts.set(k, one(k));
    expect(counts.size).toBe(3);
    expect(await counts.get('b')).toBeUndefined();
    expect(await counts.get('a')).toBeDefined();
  });

  it("doesn't keep very long addresses", async () => {
    const counts = new RequestCounts();
    await counts.set('x'.repeat(5000), one('x'));
    expect(counts.size).toBe(0);
  });
});

describe("better-auth's own limits", () => {
  beforeEach(() => void jest.useFakeTimers().setSystemTime(NOW));
  afterEach(() => void jest.useRealTimers());

  it('stops one address after its limit, and says how long to wait', async () => {
    const counts = new RequestCounts();
    for (let i = 0; i < 3; i++) expect(await counts.consume('a', rule)).toEqual({ allowed: true, retryAfter: null });
    jest.setSystemTime(NOW + 4000);
    expect(await counts.consume('a', rule)).toEqual({ allowed: false, retryAfter: 6 });
    expect((await counts.consume('b', rule)).allowed).toBe(true);
    jest.setSystemTime(NOW + 10_000);
    expect((await counts.consume('a', rule)).allowed).toBe(true);
  });

  it('counts requests sent at the same moment', async () => {
    const counts = new RequestCounts();
    const all = await Promise.all(Array.from({ length: 10 }, () => counts.consume('a', rule)));
    expect(all.filter((r) => r.allowed)).toHaveLength(3);
  });

  it("doesn't make the website's own server share one limit", async () => {
    const counts = new RequestCounts();
    for (let i = 0; i < 50; i++) expect((await counts.consume('no-trusted-ip|/get-session', rule)).allowed).toBe(true);
  });
});
