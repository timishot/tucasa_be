jest.mock('better-auth', () => {
  const real = jest.requireActual('better-auth');
  const { memoryAdapter } = jest.requireActual('better-auth/adapters/memory');
  return { ...real, betterAuth: (options: any) => real.betterAuth({ ...options, database: memoryAdapter(db), logger: { disabled: true } }) };
});
jest.mock('pg', () => ({ Pool: jest.fn() }));
// The counting itself is tested in login-tries.spec.ts.
jest.mock('./login-tries', () => {
  const real = jest.requireActual('./login-tries');
  class LoginTries {
    counts = new Map<string, number>();
    constructor(_pool: unknown, _secret: string, private readonly limit = real.TRIES_HERE) {}
    async start(who: string) {
      const n = this.counts.get(who) ?? 0;
      if (n >= this.limit) return 900;
      this.counts.set(who, n + 1);
      return 0;
    }
    async right(who: string) { this.counts.delete(who); }
    async forget(who: string) { this.counts.delete(who); }
    async unused() {}
    async wrong() { return { triesLeft: 4, waitSeconds: 0 }; }
  }
  return { ...real, LoginTries };
});

let db: Record<string, any[]>;
import { createAuthConfig } from './auth';

const API = 'https://api.example.test';
const EMAIL = 'ada@example.test';
const before = { ...process.env };

function setUp() {
  db = { user: [], account: [], session: [], verification: [], twoFactor: [], jwks: [] };
  const codes: string[] = [];
  const mail = { sendCodeEmail: async (_to: string, code: string) => void codes.push(code) };
  const auth = createAuthConfig(mail as never, {} as never);

  /** One browser: it keeps the cookies it is given. */
  const browser = () => {
    const jar = new Map<string, string>();
    const send = async (path: string, body?: object) => {
      const res = await auth.handler(
        new Request(`${API}${path}`, {
          method: body ? 'POST' : 'GET',
          headers: { origin: API, 'content-type': 'application/json', cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') },
          body: body && JSON.stringify(body),
        }),
      );
      for (const c of res.headers.getSetCookie()) {
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(c)!;
        if (value) jar.set(name, value);
        else jar.delete(name);
      }
      return res;
    };
    const post = (path: string, body: object) => send(`/api/auth${path}`, body);
    return {
      jar,
      send,
      post,
      signUp: (password: string, firstName = 'Ada') => post('/sign-up/email', { email: EMAIL, password, name: `${firstName} Obi`, firstName, lastName: 'Obi', dateOfBirth: '1990-05-01T00:00:00.000Z' }),
      logIn: (password: string) => post('/sign-in/email', { email: EMAIL, password }),
      async typeCode() {
        await post('/email-otp/send-verification-otp', { email: EMAIL, type: 'email-verification' });
        return post('/email-otp/verify-email', { email: EMAIL, otp: codes.at(-1) });
      },
    };
  };
  return { auth, browser, codes };
}

beforeEach(() => Object.assign(process.env, { BETTER_AUTH_SECRET: 'a-test-only-value-that-is-long-enough', BETTER_AUTH_URL: API }));
afterAll(() => { process.env = before; });

// Real password hashing is slow when every test file runs at once.
jest.setTimeout(30_000);

describe('signing up', () => {
  it('works as usual: sign up, type the code, log in with the same password', async () => {
    const { browser } = setUp();
    const ada = browser();
    expect((await ada.signUp('adas-password')).status).toBe(200);
    expect((await ada.logIn('adas-password')).status).toBe(403);
    expect((await ada.typeCode()).status).toBe(200);
    expect([...ada.jar.keys()].filter((k) => k.includes('own_details'))).toEqual([]);
    expect((await browser().logIn('adas-password')).status).toBe(200);
  });

  it('keeps the password when they log in and type the code in another browser', async () => {
    const { browser } = setUp();
    await browser().signUp('adas-password');
    const phone = browser();
    await phone.logIn('adas-password');
    expect((await phone.typeCode()).status).toBe(200);
    expect((await browser().logIn('adas-password')).status).toBe(200);
  });

  it("uses the password and name of whoever proves the email, not of whoever signed up first", async () => {
    const { browser } = setUp();
    await browser().signUp('first-password', 'Someone');
    const ada = browser();
    await ada.signUp('adas-password');
    expect((await ada.typeCode()).status).toBe(200);
    expect((await browser().logIn('first-password')).status).toBe(401);
    expect((await browser().logIn('adas-password')).status).toBe(200);
    expect(db.user).toHaveLength(1);
    expect(db.user[0]).toMatchObject({ firstName: 'Ada', name: 'Ada Obi', dateOfBirth: new Date('1990-05-01') });
  });

  it('drops a password that was not typed in this browser', async () => {
    const { browser } = setUp();
    await browser().signUp('first-password');
    expect((await browser().typeCode()).status).toBe(200);
    expect((await browser().logIn('first-password')).status).toBe(401);
  });

  it("drops an unproven account's password and log-ins when Google proves the email", async () => {
    const { auth, browser } = setUp();
    await browser().signUp('first-password');
    const { id } = db.user[0];
    db.session.push({ id: 's1', userId: id, token: 't1', expiresAt: new Date(Date.now() + 1e6) });
    const { internalAdapter } = await auth.$context;
    await internalAdapter.linkAccount({ providerId: 'google', accountId: 'g1', userId: id });
    await internalAdapter.updateUser(id, { emailVerified: true });
    expect(db.account.map((a) => a.providerId)).toEqual(['google']);
    expect(db.session).toEqual([]);
    expect((await browser().logIn('first-password')).status).toBe(401);
  });

  it('keeps the password of a proven account when Google is added', async () => {
    const { auth, browser } = setUp();
    const ada = browser();
    await ada.signUp('adas-password');
    await ada.typeCode();
    await (await auth.$context).internalAdapter.linkAccount({ providerId: 'google', accountId: 'g1', userId: db.user[0].id });
    expect((await browser().logIn('adas-password')).status).toBe(200);
  });
});

describe('codes', () => {
  it('limits guesses sent at the same moment', async () => {
    const { browser } = setUp();
    await browser().signUp('adas-password');
    const all = await Promise.all(Array.from({ length: 30 }, () => browser().post('/email-otp/verify-email', { email: EMAIL, otp: 'wrong' })));
    expect(all.filter((r) => r.status === 429)).toHaveLength(10);
  });
});

describe('routes that are switched off', () => {
  it.each(['/phone-number/request-password-reset', '/phone-number/reset-password', '/sign-in/phone-number', '/admin/set-role'])('%s', async (path) => {
    expect((await setUp().browser().post(path, { phoneNumber: '+2348000000001' })).status).toBe(404);
  });

  it.each(['/admin/set-user-password', '/admin/list-users', '/sign-in/email-otp'])('%s, at any address', async (path) => {
    const b = setUp().browser();
    const body = path.endsWith('list-users') ? undefined : {};
    for (const start of ['/api/auth', '/x/api/auth']) expect((await b.send(start + path, body)).status).toBe(404);
  });

  it('answers only at its own address', async () => {
    expect((await setUp().browser().send('/x/api/auth/get-session')).status).toBe(404);
    expect((await setUp().browser().send('/api/auth/get-session')).status).toBe(200);
  });
});
