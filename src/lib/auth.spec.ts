// better-auth stops checking which website a request came from while testing, so that is turned back on.
jest.mock('better-auth', () => {
  const real = jest.requireActual('better-auth');
  const { memoryAdapter } = jest.requireActual('better-auth/adapters/memory');
  return { ...real, betterAuth: (options: any) => real.betterAuth({ ...options, advanced: { ...options.advanced, disableOriginCheck: false }, database: memoryAdapter(db), logger: { disabled: true } }) };
});
jest.mock('pg', () => ({ Pool: jest.fn(() => ({ query: (...a: unknown[]) => mockQuery(...a) })) }));
const mockQuery = jest.fn();
// The counting itself is tested in login-tries.spec.ts.
jest.mock('./login-tries', () => {
  const real = jest.requireActual('./login-tries');
  class LoginTries {
    counts = new Map<string, number>();
    constructor(_pool: unknown, _secret: string, private readonly limit = real.TRIES_HERE) {}
    // Devices the owner knows are counted apart.
    async start(email: string, _address: unknown, device?: string | null) {
      const who = device ? `${email} ${device}` : email;
      const n = this.counts.get(who) ?? 0;
      if (n >= this.limit) return 900;
      this.counts.set(who, n + 1);
      return 0;
    }
    async right(email: string, _address: unknown, device?: string | null) { this.counts.delete(device ? `${email} ${device}` : email); }
    async forget(who: string) { this.counts.delete(who); }
    async unused() {}
    async wrong() { return { triesLeft: 4, waitSeconds: 0 }; }
  }
  return { ...real, LoginTries };
});
/** Keeps the counts "login_tries" would, and nothing else. */
const countSends = () => {
  const counts = new Map<string, number>();
  mockQuery.mockReset().mockImplementation(async (sql: string, args: string[]) => {
    if (!sql.includes('INSERT INTO "login_tries"')) return { rows: [] };
    const tries = (counts.get(args[0]) ?? 0) + 1;
    counts.set(args[0], tries);
    return { rows: [{ tries, startedAt: new Date() }] };
  });
};

let db: Record<string, any[]>;
import { createSign, generateKeyPairSync } from 'node:crypto';
import { createAuthConfig } from './auth';

const API = 'https://api.example.test';
const EMAIL = 'ada@example.test';
const before = { ...process.env };

/** Mail goes out after the answer. */
const mailSent = () => new Promise((done) => setTimeout(done, 20));

function setUp() {
  db = { user: [], account: [], session: [], verification: [], twoFactor: [], jwks: [] };
  countSends();
  const codes: string[] = [];
  const mail = {
    sendCodeEmail: jest.fn(async (_to: string, code: string, _why?: string) => void codes.push(code)),
    sendHasAccountEmail: jest.fn(async () => undefined),
    sendPasswordResetEmail: jest.fn(async (..._: string[]): Promise<void> => undefined),
  };
  const texts = {
    canText: true,
    text: jest.fn(async (_to: string, body: string) => void codes.push(body.slice(0, 6))),
    sendOTP: jest.fn(async () => undefined),
    verifyOTP: jest.fn(async (_phone: string, code: string) => ({ status: code === '123456' ? 'approved' : 'pending' })),
  };
  const auth = createAuthConfig(mail as never, texts as never);

  /** One browser: it keeps the cookies it is given. */
  const browser = () => {
    const jar = new Map<string, string>();
    const send = async (path: string, body?: object, more: Record<string, string> = {}) => {
      const res = await auth.handler(
        new Request(`${API}${path}`, {
          method: body ? 'POST' : 'GET',
          headers: { origin: API, 'content-type': 'application/json', ...(jar.size && { cookie: [...jar].map(([k, v]) => `${k}=${v}`).join('; ') }), ...more },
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
    const post = (path: string, body: object, more?: Record<string, string>) => send(`/api/auth${path}`, body, more);
    return {
      jar,
      send,
      post,
      signUp: (password: string, firstName = 'Ada') => post('/sign-up/email', { email: EMAIL, password, name: `${firstName} Obi`, firstName, lastName: 'Obi', dateOfBirth: '1990-05-01T00:00:00.000Z' }),
      logIn: (password: string) => post('/sign-in/email', { email: EMAIL, password }),
      async typeCode() {
        await post('/email-otp/send-verification-otp', { email: EMAIL, type: 'email-verification' });
        await mailSent();
        return post('/email-otp/verify-email', { email: EMAIL, otp: codes.at(-1) });
      },
    };
  };
  return { auth, browser, codes, mail, texts };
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

/** An account that can log in, with the browser it was made in. */
async function member(at = setUp()) {
  const ada = at.browser();
  await ada.signUp('adas-password');
  await ada.typeCode();
  return { ...at, ada };
}
const codeOf = async (res: Response) => (await res.json()).code;

describe('an emailed code', () => {
  it("doesn't log in an account that is already checked, and tells its owner to log in", async () => {
    const { browser, mail, codes } = await member();
    const sent = codes.length;
    const other = browser();
    const asked = await other.post('/email-otp/send-verification-otp', { email: EMAIL, type: 'email-verification' });
    expect(asked.status).toBe(200);
    await mailSent();
    expect(codes).toHaveLength(sent);
    expect(mail.sendHasAccountEmail).toHaveBeenCalledWith(EMAIL, expect.stringMatching(/login$/), expect.stringMatching(/forgot-password$/));
    expect((await other.post('/email-otp/verify-email', { email: EMAIL, otp: codes.at(-1) })).status).toBe(400);
    expect([...other.jar.keys()].filter((k) => k.includes('session'))).toEqual([]);
  });

  it('gives the same answer whether or not the email has an account', async () => {
    const { browser } = setUp();
    await browser().signUp('adas-password');
    const b = browser();
    for (const email of [EMAIL, 'nobody@example.test']) await b.post('/email-otp/send-verification-otp', { email, type: 'email-verification' });
    const answers = async (email: string) => {
      const all: string[] = [];
      for (let i = 0; i < 22; i++) {
        const res = await b.post('/email-otp/verify-email', { email, otp: 'wrong' });
        all.push(`${res.status} ${await res.text()}`);
      }
      return all;
    };
    expect(await answers(EMAIL)).toEqual(await answers('nobody@example.test'));
  });

  it("doesn't wait for the mail to go", async () => {
    const { browser, mail, ada } = await member();
    mail.sendPasswordResetEmail.mockReturnValue(new Promise(() => undefined));
    expect((await browser().post('/request-password-reset', { email: EMAIL })).status).toBe(200);
    expect(mail.sendPasswordResetEmail).toHaveBeenCalled();
    expect(ada.jar.size).toBeGreaterThan(0);
  });
});

describe('a password', () => {
  it('logs out every device when it is reset', async () => {
    const { browser, mail, ada } = await member();
    expect(await (await ada.send('/api/auth/get-session')).json()).not.toBeNull();
    await browser().post('/request-password-reset', { email: EMAIL });
    await mailSent();
    const token = mail.sendPasswordResetEmail.mock.calls[0][2];
    expect((await browser().post('/reset-password', { token, newPassword: 'a-new-password' })).status).toBe(200);
    expect(await (await ada.send('/api/auth/get-session')).json()).toBeNull();
    expect((await browser().logIn('a-new-password')).status).toBe(200);
  });

  it('is still counted when the log-in is refused for another reason', async () => {
    const { browser } = await member();
    const b = browser();
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      if (i === 4) expect((await b.post('/sign-in/email', { email: EMAIL, password: 'x' }, { 'sec-fetch-site': 'cross-site', 'sec-fetch-mode': 'navigate' })).status).toBe(403);
      else statuses.push((await b.logIn('wrong-password')).status);
    }
    expect(statuses).toEqual([401, 401, 401, 401, 429]);
  });

  it.each([
    ['/change-password', { currentPassword: 'wrong-password', newPassword: 'a-new-password' }],
    ['/two-factor/disable', { password: 'wrong-password' }],
  ])('typed again at %s has 5 tries', async (path, body) => {
    const { ada, browser } = await member();
    for (let i = 0; i < 5; i++) expect((await ada.post(path, body)).status).toBe(400);
    const res = await ada.post(path, body);
    expect([res.status, await codeOf(res)]).toEqual([429, 'TOO_MANY_WRONG_PASSWORDS']);
    // Their log-in has its own tries.
    expect((await browser().logIn('adas-password')).status).toBe(200);
  });

  it('can still be changed after a wrong try', async () => {
    const { ada, browser } = await member();
    await ada.post('/change-password', { currentPassword: 'wrong-password', newPassword: 'a-new-password' });
    expect((await ada.post('/change-password', { currentPassword: 'adas-password', newPassword: 'a-new-password' })).status).toBe(200);
    expect((await browser().logIn('a-new-password')).status).toBe(200);
  });
});

describe('wrong passwords typed by someone else', () => {
  const useUp = async (browser: ReturnType<typeof setUp>['browser']) => {
    for (let i = 0; i < 5; i++) await browser().logIn('wrong-password');
    expect((await browser().logIn('adas-password')).status).toBe(429);
  };

  it("don't stop the owner on a device they've logged in from", async () => {
    const { browser, ada } = await member();
    await useUp(browser);
    expect((await ada.logIn('adas-password')).status).toBe(200);
    // It still has its own 5 tries.
    for (let i = 0; i < 5; i++) expect((await ada.logIn('wrong-password')).status).toBe(401);
    expect((await ada.logIn('adas-password')).status).toBe(429);
  });

  it('do stop a device that only looks known, or is known to another account', async () => {
    const { browser, ada } = await member();
    const cookie = [...ada.jar].find(([k]) => k.includes('known_device'))!;
    const other = browser();
    other.jar.set(cookie[0], `${cookie[1].split('.')[0]}.${'0'.repeat(32)}`);
    await useUp(browser);
    expect((await other.logIn('adas-password')).status).toBe(429);
  });

  it("don't count a password without its two-step code as logged in", async () => {
    const { browser } = await member();
    db.user[0].twoFactorEnabled = true;
    const other = browser();
    await other.logIn('adas-password');
    expect([...other.jar.keys()].filter((k) => k.includes('known_device'))).toEqual([]);
  });
});

it('lists the devices of someone who logged in long ago', async () => {
  const { ada } = await member();
  db.session[0].createdAt = new Date(Date.now() - 5 * 86_400_000);
  const res = await ada.send('/api/auth/list-sessions');
  expect(res.status).toBe(200);
  expect(await res.json()).toHaveLength(1);
});

describe('two-step login', () => {
  async function withTwoStep() {
    const all = await member();
    expect((await all.ada.post('/two-factor/enable', { password: 'adas-password' })).status).toBe(200);
    await all.ada.post('/two-factor/send-otp', {});
    await mailSent();
    expect((await all.ada.post('/two-factor/verify-otp', { code: all.codes.at(-1) })).status).toBe(200);
    return all;
  }

  it('works as usual: password, then the code', async () => {
    const { browser, codes } = await withTwoStep();
    const phone = browser();
    expect(await (await phone.logIn('adas-password')).json()).toMatchObject({ twoFactorRedirect: true });
    expect((await phone.post('/two-factor/send-otp', {})).status).toBe(200);
    await mailSent();
    expect((await phone.post('/two-factor/verify-otp', { code: 'wrong' })).status).toBe(401);
    expect((await phone.post('/two-factor/verify-otp', { code: codes.at(-1) })).status).toBe(200);
    expect(await (await phone.send('/api/auth/get-session')).json()).not.toBeNull();
  });

  it('can be turned on after an earlier try was left unfinished', async () => {
    const { ada, codes } = await member();
    await ada.post('/two-factor/enable', { password: 'adas-password' });
    expect((await ada.post('/two-factor/enable', { password: 'adas-password' })).status).toBe(200);
    await ada.post('/two-factor/send-otp', {});
    await mailSent();
    expect((await ada.post('/two-factor/verify-otp', { code: codes.at(-1) })).status).toBe(200);
    expect(db.user[0].twoFactorEnabled).toBe(true);
  });

  it('can be set up by someone who only used Google, once they set a password from the emailed link', async () => {
    const { ada, browser, codes, mail } = await member();
    db.account = db.account.filter((a) => a.providerId !== 'credential');
    expect((await ada.post('/request-password-reset', { email: EMAIL, redirectTo: 'http://localhost:3000/reset-password' })).status).toBe(200);
    await mailSent();
    const token = (mail as unknown as { sendPasswordResetEmail: jest.Mock }).sendPasswordResetEmail.mock.calls.at(-1)![2];
    expect((await browser().post('/reset-password', { token, newPassword: 'a-new-password' })).status).toBe(200);
    const again = browser();
    expect((await again.logIn('a-new-password')).status).toBe(200);
    expect((await again.post('/two-factor/enable', { password: 'a-new-password' })).status).toBe(200);
    await again.post('/two-factor/send-otp', {});
    await mailSent();
    expect((await again.post('/two-factor/verify-otp', { code: codes.at(-1) })).status).toBe(200);
    expect(db.user[0].twoFactorEnabled).toBe(true);
  });

  it('gives backup codes that each log in once, without any message arriving', async () => {
    const { ada, browser, codes } = await member();
    const { backupCodes } = await (await ada.post('/two-factor/enable', { password: 'adas-password' })).json();
    await ada.post('/two-factor/send-otp', {});
    await mailSent();
    await ada.post('/two-factor/verify-otp', { code: codes.at(-1) });
    const use = async () => {
      const phone = browser();
      await phone.logIn('adas-password');
      const { status } = await phone.post('/two-factor/verify-backup-code', { code: backupCodes[0], trustDevice: true });
      return [status, !!(await (await phone.send('/api/auth/get-session')).json())];
    };
    expect(await use()).toEqual([200, true]);
    expect(await use()).toEqual([401, false]);
  });

  it('gives new backup codes for the right password, and the old ones stop', async () => {
    const { ada, browser, codes } = await member();
    const { backupCodes: old } = await (await ada.post('/two-factor/enable', { password: 'adas-password' })).json();
    await ada.post('/two-factor/send-otp', {});
    await mailSent();
    await ada.post('/two-factor/verify-otp', { code: codes.at(-1) });
    expect((await ada.post('/two-factor/generate-backup-codes', { password: 'not-hers' })).status).toBe(400);
    const { backupCodes: fresh } = await (await ada.post('/two-factor/generate-backup-codes', { password: 'adas-password' })).json();
    expect(fresh).toHaveLength(10);
    const use = async (code: string) => {
      const phone = browser();
      await phone.logIn('adas-password');
      return (await phone.post('/two-factor/verify-backup-code', { code, trustDevice: true })).status;
    };
    expect(await use(old[1])).toBe(401);
    expect(await use(fresh[1])).toBe(200);
  });

  it.each(['/two-factor/verify-totp', '/two-factor/verify-otp', '/two-factor/verify-backup-code'])('%s: 5 tries, however they are sent', async (path) => {
    const { browser } = await withTwoStep();
    const other = browser();
    await other.logIn('adas-password');
    await other.post('/two-factor/send-otp', {});
    const all = await Promise.all(Array.from({ length: 12 }, () => other.post(path, { code: '000000x' })));
    expect(all.filter((r) => r.status === 429)).toHaveLength(7);
    // Starting the log-in again doesn't give more.
    const again = browser();
    await again.logIn('adas-password');
    expect(await codeOf(await again.post(path, { code: '000000x' }))).toBe('TOO_MANY_WRONG_CODES');
  });

  it('sends up to 10 codes an hour, never by text to a satellite number', async () => {
    const { ada, texts, mail } = await withTwoStep();
    Object.assign(db.user[0], { phoneNumber: '+2348030000001', phoneNumberVerified: true });
    expect((await ada.post('/two-factor/send-otp', {})).status).toBe(200);
    expect(texts.text).toHaveBeenCalledTimes(1);
    db.user[0].phoneNumber = '+882160000001';
    const mails = mail.sendCodeEmail.mock.calls.length;
    for (let i = 0; i < 8; i++) expect((await ada.post('/two-factor/send-otp', {})).status).toBe(200);
    expect(texts.text).toHaveBeenCalledTimes(1);
    expect(mail.sendCodeEmail).toHaveBeenCalledTimes(mails + 8);
    expect(await codeOf(await ada.post('/two-factor/send-otp', {}))).toBe('TOO_MANY_CODES');
  });
});

describe('logging in with Google', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });

  /** Google's own part is made up: it says this is Ada. */
  async function withGoogle(role: string, twoFactorEnabled = true) {
    Object.assign(process.env, { GOOGLE_CLIENT_ID: 'test-client', GOOGLE_CLIENT_SECRET: 'test-only' });
    const all = await member();
    await all.ada.post('/two-factor/enable', { password: 'adas-password' });
    Object.assign(db.user[0], { role, twoFactorEnabled });
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const idToken = `${part({ alg: 'none' })}.${part({ sub: 'g1', email: EMAIL, email_verified: true, name: 'Ada Obi' })}.x`;
    global.fetch = jest.fn(async () => new Response(JSON.stringify({ access_token: 'a', id_token: idToken, token_type: 'Bearer' }), { headers: { 'content-type': 'application/json' } })) as never;
    const google = async (b: ReturnType<typeof all.browser>) => {
      const { url } = await (await b.post('/sign-in/social', { provider: 'google', callbackURL: `${API}/home` })).json();
      return b.send(`/api/auth/callback/google?code=c&state=${new URL(url).searchParams.get('state')}`);
    };
    const loggedIn = async (b: ReturnType<typeof all.browser>) => !!(await (await b.send('/api/auth/get-session')).json());
    return { ...all, google, loggedIn };
  }

  it('asks staff for their code, and remembers the device', async () => {
    const { browser, google, loggedIn, codes } = await withGoogle('admin');
    const phone = browser();
    const back = await google(phone);
    expect([back.status, back.headers.get('location')]).toEqual([302, `${API}/login?step=code`]);
    expect(await loggedIn(phone)).toBe(false);
    expect([...phone.jar.keys()].filter((k) => k.includes('known_device'))).toEqual([]);
    expect((await phone.post('/two-factor/send-otp', {})).status).toBe(200);
    await mailSent();
    expect((await phone.post('/two-factor/verify-otp', { code: 'wrong' })).status).toBe(401);
    expect(await loggedIn(phone)).toBe(false);
    expect((await phone.post('/two-factor/verify-otp', { code: codes.at(-1), trustDevice: true })).status).toBe(200);
    expect(await loggedIn(phone)).toBe(true);
    // The same device goes straight in next time; another one doesn't.
    await phone.post('/sign-out', {});
    expect((await google(phone)).headers.get('location')).toBe(`${API}/home`);
    expect(await loggedIn(phone)).toBe(true);
    const other = browser();
    await google(other);
    expect(await loggedIn(other)).toBe(false);
  });

  it("joins an account whose email was never proven, and drops that account's password", async () => {
    const { browser, google, loggedIn } = await withGoogle('tenant', false);
    db.user[0].emailVerified = false;
    const phone = browser();
    expect((await google(phone)).headers.get('location')).toBe(`${API}/home`);
    expect(await loggedIn(phone)).toBe(true);
    expect(db.user).toHaveLength(1);
    expect(db.account.map((a) => a.providerId)).toEqual(['google']);
  });

  it('asks staff too when a page sends what Google gave it', async () => {
    const { browser, loggedIn } = await withGoogle('admin');
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const part = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const body = `${part({ alg: 'RS256', kid: 'k1' })}.${part({ iss: 'https://accounts.google.com', aud: 'test-client', iat: now, exp: now + 600, sub: 'g1', email: EMAIL, email_verified: true, name: 'Ada Obi' })}`;
    const token = `${body}.${createSign('RSA-SHA256').update(body).sign(privateKey).toString('base64url')}`;
    global.fetch = jest.fn(async () => new Response(JSON.stringify({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }] }), { headers: { 'content-type': 'application/json' } })) as never;
    const phone = browser();
    expect(await (await phone.post('/sign-in/social', { provider: 'google', idToken: { token } })).json()).toEqual({ twoFactorRedirect: true, twoFactorMethods: ['otp'] });
    expect(await loggedIn(phone)).toBe(false);
  });

  it.each([['tenant', true], ['admin', false]])('goes straight in for role %s with two-step login on: %s', async (role, on) => {
    const { browser, google, loggedIn } = await withGoogle(role, on);
    const phone = browser();
    expect((await google(phone)).headers.get('location')).toBe(`${API}/home`);
    expect(await loggedIn(phone)).toBe(true);
  });
});

describe('a phone number', () => {
  const NUMBER = '+2348030000001';

  it('is checked and saved by someone logged in, as usual', async () => {
    const { ada, texts } = await member();
    expect((await ada.post('/phone-number/send-otp', { phoneNumber: NUMBER })).status).toBe(200);
    expect(texts.sendOTP).toHaveBeenCalledWith(NUMBER, 'sms');
    expect((await ada.post('/phone-number/verify', { phoneNumber: NUMBER, code: '000000', updatePhoneNumber: true })).status).toBe(400);
    expect((await ada.post('/phone-number/verify', { phoneNumber: NUMBER, code: '123456', updatePhoneNumber: true })).status).toBe(200);
    expect(db.user[0]).toMatchObject({ phoneNumber: NUMBER, phoneNumberVerified: true });
    expect((await ada.post('/phone-number/verify', { phoneNumber: NUMBER, code: '123456', disableSession: true })).status).toBe(200);
  });

  it('gets no code, and logs nobody in, without a log-in', async () => {
    const { browser, texts } = await member();
    Object.assign(db.user[0], { phoneNumber: NUMBER, phoneNumberVerified: true });
    const other = browser();
    expect((await other.post('/phone-number/send-otp', { phoneNumber: NUMBER })).status).toBe(401);
    expect((await other.post('/phone-number/verify', { phoneNumber: NUMBER, code: '123456' })).status).toBe(401);
    expect(texts.sendOTP).not.toHaveBeenCalled();
    expect(texts.verifyOTP).not.toHaveBeenCalled();
  });

  it("can't be used to log in to another account from inside one", async () => {
    const { ada } = await member();
    db.user.push({ ...db.user[0], id: 'someone-else', email: 'bola@example.test', phoneNumber: NUMBER });
    for (const more of [{}, { disableSession: true }]) expect((await ada.post('/phone-number/verify', { phoneNumber: NUMBER, code: '123456', ...more })).status).toBe(400);
  });

  it('can be from any country, up to 5 codes a day outside Nigeria', async () => {
    const { ada, texts } = await member();
    for (const phoneNumber of ['+447700900123', '+12025550123', '+8801700000001', '+886900000001', '+33700000001']) expect((await ada.post('/phone-number/send-otp', { phoneNumber })).status).toBe(200);
    expect(texts.sendOTP).toHaveBeenCalledTimes(5);
    expect((await ada.post('/phone-number/verify', { phoneNumber: '+447700900123', code: '123456', updatePhoneNumber: true })).status).toBe(200);
    expect(db.user[0].phoneNumber).toBe('+447700900123');
    expect(await codeOf(await ada.post('/phone-number/send-otp', { phoneNumber: '+447700900123' }))).toBe('TOO_MANY_CODES');
    expect((await ada.post('/phone-number/send-otp', { phoneNumber: NUMBER })).status).toBe(403);
  });

  it("isn't a satellite number, or one written wrongly", async () => {
    const { ada, texts } = await member();
    for (const phoneNumber of ['+882160000001', '+881600000001', '08030000001', '+23480300000011']) expect((await ada.post('/phone-number/send-otp', { phoneNumber })).status).toBe(400);
    expect(texts.sendOTP).not.toHaveBeenCalled();
  });

  it('gets 10 codes a day, and so does a person', async () => {
    const { ada, texts } = await member();
    for (let i = 0; i < 12; i++) await ada.post('/phone-number/send-otp', { phoneNumber: `+23480300000${10 + i}` });
    expect(texts.sendOTP).toHaveBeenCalledTimes(10);
    const res = await ada.post('/phone-number/send-otp', { phoneNumber: NUMBER });
    expect([res.status, await codeOf(res)]).toEqual([429, 'TOO_MANY_CODES']);
    expect(Number(res.headers.get('x-retry-after'))).toBeGreaterThan(23 * 3600);
  });

  it('changes only after the password, once for each change', async () => {
    const { ada } = await member();
    Object.assign(db.user[0], { phoneNumber: NUMBER, phoneNumberVerified: true });
    const other = { phoneNumber: '+2348030000002', code: '123456', updatePhoneNumber: true };
    const asked = await ada.post('/phone-number/send-otp', { phoneNumber: other.phoneNumber });
    expect([asked.status, await asked.json()]).toEqual([403, expect.objectContaining({ code: 'CONFIRM_NEEDED', by: 'password' })]);
    expect(await codeOf(await ada.post('/phone-number/verify', other))).toBe('CONFIRM_NEEDED');
    expect((await ada.post('/confirm-me/password', { password: 'wrong-password' })).status).toBe(400);
    expect((await ada.post('/phone-number/send-otp', { phoneNumber: other.phoneNumber })).status).toBe(403);
    expect((await ada.post('/confirm-me/password', { password: 'adas-password' })).status).toBe(200);
    expect((await ada.post('/phone-number/send-otp', { phoneNumber: other.phoneNumber })).status).toBe(200);
    expect((await ada.post('/phone-number/verify', other)).status).toBe(200);
    expect(db.user[0].phoneNumber).toBe(other.phoneNumber);
    expect((await ada.post('/phone-number/send-otp', { phoneNumber: NUMBER })).status).toBe(403);
  });

  it('changes after an emailed code for someone without a password', async () => {
    const { ada, browser, codes, mail } = await member();
    expect(await codeOf(await ada.post('/confirm-me/send-code', {}))).toBe('PASSWORD_NEEDED');
    db.account = db.account.filter((a) => a.providerId !== 'credential');
    Object.assign(db.user[0], { phoneNumber: NUMBER, phoneNumberVerified: true });
    expect(await (await ada.post('/phone-number/send-otp', { phoneNumber: '+2348030000002' })).json()).toMatchObject({ by: 'email' });
    expect((await ada.post('/confirm-me/send-code', {})).status).toBe(200);
    await mailSent();
    expect(mail.sendCodeEmail).toHaveBeenLastCalledWith(EMAIL, codes.at(-1), 'phone', 10);
    expect(await codeOf(await ada.post('/confirm-me/code', { code: 'wrong' }))).toBe('INVALID_CODE');
    expect((await ada.post('/confirm-me/code', { code: codes.at(-1) })).status).toBe(200);
    expect((await ada.post('/confirm-me/code', { code: codes.at(-1) })).status).toBe(400);
    expect((await ada.post('/phone-number/send-otp', { phoneNumber: '+2348030000002' })).status).toBe(200);
    expect((await browser().post('/confirm-me/code', { code: codes.at(-1) })).status).toBe(401);
  });

  it('gives 5 tries at the emailed code', async () => {
    const { ada } = await member();
    db.account = db.account.filter((a) => a.providerId !== 'credential');
    await ada.post('/confirm-me/send-code', {});
    const all = await Promise.all(Array.from({ length: 8 }, () => ada.post('/confirm-me/code', { code: 'wrong' })));
    expect(all.filter((r) => r.status === 429)).toHaveLength(3);
  });

  it('moves from an account that never checked it, only once the code is right', async () => {
    const { ada } = await member();
    db.user.push({ ...db.user[0], id: 'someone-else', email: 'bola@example.test', phoneNumber: NUMBER, phoneNumberVerified: false });
    const counted = mockQuery.getMockImplementation()!;
    mockQuery.mockImplementation(async (sql: string, args: string[]) => {
      if (!sql.includes('SET "phoneNumber" = NULL')) return counted(sql, args);
      for (const u of db.user) if (u.phoneNumber === args[0] && u.id !== args[1] && !u.phoneNumberVerified) u.phoneNumber = null;
      return { rows: [] };
    });
    await ada.post('/phone-number/verify', { phoneNumber: NUMBER, code: '000000', updatePhoneNumber: true });
    expect(db.user[1].phoneNumber).toBe(NUMBER);
    expect((await ada.post('/phone-number/verify', { phoneNumber: NUMBER, code: '123456', updatePhoneNumber: true })).status).toBe(200);
    expect(db.user.map((u) => u.phoneNumber)).toEqual([NUMBER, null]);
  });

  it("isn't taken at sign-up, or changed with the profile", async () => {
    const { browser } = setUp();
    const res = await browser().post('/sign-up/email', { email: EMAIL, password: 'adas-password', name: 'Ada Obi', firstName: 'Ada', lastName: 'Obi', phoneNumber: NUMBER });
    expect(res.status).toBe(400);
    expect(db.user).toEqual([]);
    const { ada } = await member();
    expect((await ada.post('/update-user', { phoneNumber: NUMBER })).status).toBe(400);
  });
});

it("a name TuCasa has an ID for can't be changed, but saving it unchanged is fine", async () => {
  const { ada } = await member();
  mockQuery.mockImplementation(async (sql: string) => ({ rows: sql.includes('"landlord_verification"') && sql.includes('"agent_profile"') ? [{ ...db.user[0] }] : [] }));
  const res = await ada.post('/update-user', { firstName: 'Someone' });
  expect([res.status, await codeOf(res)]).toEqual([400, 'NAME_LOCKED']);
  expect((await ada.post('/update-user', { firstName: 'Ada', bio: 'Hello' })).status).toBe(200);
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
