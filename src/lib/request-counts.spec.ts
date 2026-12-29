import { RequestCounts } from './request-counts';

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
