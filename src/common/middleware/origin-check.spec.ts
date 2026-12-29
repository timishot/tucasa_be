import { originCheck } from './origin-check';

const before = { ...process.env };
beforeAll(() => Object.assign(process.env, { NODE_ENV: 'production', APP_ORIGINS: 'https://example.test,https://admin.example.test' }));
afterAll(() => { process.env = before; });

/** 200 if it goes on to the route. */
function answer(method: string, origin?: string) {
  let status = 0;
  const res: any = { status: (s: number) => ((status = s), res), json: () => res };
  originCheck({ method, headers: { host: 'api.example.test', ...(origin && { origin }) } } as any, res, () => (status = 200));
  return status;
}

describe('where a change comes from', () => {
  it.each(['POST', 'PUT', 'PATCH', 'DELETE'])('%s only from our own pages', (method) => {
    for (const ours of ['https://example.test', 'https://admin.example.test', 'https://api.example.test']) expect(answer(method, ours)).toBe(200);
    for (const other of ['https://s3.example.test', 'https://example.test.evil.test', 'http://example.test', 'null']) expect(answer(method, other)).toBe(403);
  });

  it('lets other servers through, which send no Origin', () => expect(answer('POST')).toBe(200));
  it('leaves reading alone', () => expect(answer('GET', 'https://other.test')).toBe(200));
});
