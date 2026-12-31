// import { Plan } from '@/database/entities';
import { MailService } from '@/modules/mail/mail.service';
import { TwilioService } from '@/modules/twilio/twilio.service';
import { betterAuth } from 'better-auth';
import { dbPassword } from '@/config/db-password';
import { LONGEST_NAME, nameOk, NAME_WORDS } from '@/common/utils/person-name';
import { APIError, createAuthMiddleware, getIP, getSessionFromCtx, isAPIError } from 'better-auth/api';
import {
  admin,
  emailOTP,
  openAPI,
  jwt,
  multiSession,
  phoneNumber,
  twoFactor,
} from 'better-auth/plugins';
import { Pool } from 'pg';

import { Role } from '@/common/enums/role.enum';
import { NAME_LOCKED } from '@/common/utils/name-lock';
import { siteUrl } from '@/common/utils/site';
import { CodeSends } from '@/lib/code-sends';
import { CONFIRM_PATHS, confirmMe, hasPassword, isConfirmed, useUpConfirmation } from '@/lib/confirm-me';
import { knownDevice, rememberDevice } from '@/lib/known-device';
import { askStaffAfterGoogle, staffFromGoogle } from '@/lib/staff-google-code';
import { LoginTries, TRIES_ANYWHERE } from '@/lib/login-tries';
import { ownDetails, ownDetailsCookie, readOwnDetails, type OwnDetails } from '@/lib/own-details';
import { ac, roles } from '@/lib/permissions';
import { RequestCounts } from '@/lib/request-counts';
import {
  getAllowedOrigins,
  getCookieDomain,
  getCookiePrefix,
  getCookieSameSite,
} from '@/config/origins.config';

export { Role };


/** Once an ID is sent for checking, the name and birthday it proves stay put. */
const LOCKED_BY_ID = ['name', 'firstName', 'lastName', 'dateOfBirth'];

// Staff change accounts through our own routes, which check their role and keep a record.
const ADMIN_PATHS_OFF = [
  'ban-user', 'create-user', 'get-user', 'has-permission', 'impersonate-user', 'list-user-sessions', 'list-users', 'remove-user',
  'revoke-user-session', 'revoke-user-sessions', 'set-role', 'set-user-password', 'stop-impersonating', 'unban-user', 'update-user',
].map((path) => `/admin/${path}`);

/**
 * Emailed codes are only for checking a new email address. These would also let a code stand in
 * for the password, which skips two-step login, or change the account's email.
 */
const CODE_PATHS_OFF = [
  '/sign-in/email-otp',
  '/email-otp/check-verification-otp',
  '/forget-password/email-otp',
  '/email-otp/request-password-reset',
  '/email-otp/reset-password',
  '/email-otp/request-email-change',
  '/email-otp/change-email',
];
/**
 * Nobody logs in with a phone number and password here, and it would go round the limit on wrong
 * passwords. A forgotten password is reset by email only.
 */
const PHONE_PASSWORD_OFF = ['/sign-in/phone-number', '/phone-number/request-password-reset', '/phone-number/reset-password'];
const PATHS_OFF = [...CODE_PATHS_OFF, ...PHONE_PASSWORD_OFF, ...ADMIN_PATHS_OFF];
/** Minutes a code from us works for. */
const CODE_MINUTES = 10;

/** Any country's numbers, except satellite and shared-cost ones: those belong to no country and cost the most to reach. */
const canReach = (phone: unknown): phone is string => typeof phone === 'string' && /^\+(?!870|878|881|882|883|888|979|800|808)[1-9]\d{9,14}$/.test(phone) && (!phone.startsWith('+234') || phone.length === 14);
/** Codes in a day to check a phone number. Many phones share one internet address, so that limit is wide. */
const CODES_A_DAY = { person: 10, number: 10, address: 100, abroad: 5 };
/** Codes in an hour to finish logging in. */
const LOGIN_CODES_AN_HOUR = 10;

/** Someone logged in types their password again to use these. */
const PASSWORD_AGAIN = [
  '/verify-password',
  '/change-password',
  CONFIRM_PATHS.password,
  '/two-factor/enable',
  '/two-factor/disable',
  '/two-factor/get-totp-uri',
  '/two-factor/generate-backup-codes',
];
const TWO_STEP_CODE = ['/two-factor/verify-totp', '/two-factor/verify-otp', '/two-factor/verify-backup-code'];
const WRONG_GUESS = ['INVALID_PASSWORD', 'INVALID_CODE', 'INVALID_BACKUP_CODE'];
/** The password was right, but this account can't log in. */
const RIGHT_BUT_STOPPED = ['EMAIL_NOT_VERIFIED', 'BANNED_USER'];
/** These would say whether an email has an account, so they all get one answer. */
const EMAILED_CODE_FAILED = ['INVALID_OTP', 'OTP_EXPIRED', 'TOO_MANY_ATTEMPTS', 'USER_NOT_FOUND'];

const tooMany = (code: string, message: string, wait: number) =>
  new APIError('TOO_MANY_REQUESTS', { code, message }, { 'X-Retry-After': String(wait) });

/** Where people type their own name. */
const NAMES_IN = ['/sign-up/email', '/update-user'];

const sameValue = (a: unknown, b: unknown) =>
  a instanceof Date || b instanceof Date
    ? new Date(a as string).toISOString().slice(0, 10) === new Date(b as string).toISOString().slice(0, 10)
    : (a ?? '') === (b ?? '');

export const createAuthConfig = (
  mailService: MailService,
  twilioService: TwilioService,
) => {
  const pool = new Pool({
    host: process.env.POSTGRESQL_HOST || 'localhost',
    port: Number(process.env.POSTGRESQL_PORT) || 5432,
    user: process.env.POSTGRESQL_USERNAME || 'localdev',
    password: dbPassword(),
    database: process.env.POSTGRESQL_DATABASE || 'tu_casa_dev',
  });

  // Signs session cookies and encrypts the JWT plugin's keys. Without it
  // better-auth falls back to a public default, so refuse to start.
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error(
      'BETTER_AUTH_SECRET must be set (at least 32 random characters)',
    );
  }

  const loginTries = new LoginTries(pool, secret);
  const addressOf = (ctx: any): string | null => {
    const from = ctx.request ?? ctx.headers;
    return from ? getIP(from, ctx.context.options) : null;
  };
  /** Whose password is being tried, from where and on which device they know, or null if this isn't a log-in. */
  const loginFrom = (ctx: any): [string, string | null, string | null] | null => {
    if (ctx.path !== '/sign-in/email') return null;
    const { email, password } = ctx.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') return null;
    return [email, addressOf(ctx), knownDevice(ctx.request?.headers, secret, email)];
  };

  /** Every guess for one email, however many codes it was sent and whether or not it has an account. */
  const codeTries = new LoginTries(pool, secret, TRIES_ANYWHERE);
  const codeFrom = (ctx: any): [string, string | null] | null => {
    if (ctx.path !== '/email-otp/verify-email' || typeof ctx.body?.email !== 'string') return null;
    return [`code:${ctx.body.email}`, addressOf(ctx)];
  };

  /** Who is typing a two-step code: already logged in, or past their password and not further yet. */
  const twoStepUser = async (ctx: any): Promise<string | null> => {
    const session = await getSessionFromCtx(ctx);
    if (session) return session.user.id;
    const cookie = await ctx.getSignedCookie(ctx.context.createAuthCookie('two_factor').name, ctx.context.secret);
    return cookie ? ((await ctx.context.internalAdapter.findVerificationValue(cookie))?.value ?? null) : null;
  };

  /** Past every step of logging in, so wrong passwords typed elsewhere won't make them wait on this device. */
  const remember = (ctx: any) => {
    const user = ctx.context.newSession?.user;
    if (!ctx.request || !user || (user.twoFactorEnabled && (ctx.path === '/sign-in/email' || staffFromGoogle(ctx)))) return;
    rememberDevice(ctx, secret, user.email);
  };

  /** Two-step codes, and passwords typed again by someone logged in. Counted apart from log-ins, so neither uses up the other's tries. */
  const guessTries = new LoginTries(pool, secret);
  /** Kept from before a guess is checked until after: by then the log-in it belongs to may be gone. */
  const guesses = new WeakMap<Request, [string, string | null]>();
  const countGuess = async (ctx: any) => {
    const kind = ctx.path === CONFIRM_PATHS.code ? 'confirm' : TWO_STEP_CODE.includes(ctx.path) ? 'two-step' : 'password';
    const isCode = kind !== 'password';
    if (!ctx.request || (!isCode && !PASSWORD_AGAIN.includes(ctx.path))) return;
    const userId = await twoStepUser(ctx);
    if (!userId) return;
    const guess: [string, string | null] = [`${kind}:${userId}`, addressOf(ctx)];
    const wait = await guessTries.start(...guess);
    if (wait)
      throw isCode
        ? tooMany('TOO_MANY_WRONG_CODES', 'Too many wrong codes. Try again later.', wait)
        : tooMany('TOO_MANY_WRONG_PASSWORDS', 'Too many wrong passwords. Try again later.', wait);
    guesses.set(ctx.request, guess);
  };

  const codeSends = new CodeSends(pool, secret);
  /** Whoever gets the code has the number, so an account that only typed it gives it up. */
  const giveUpNumber = async (phone: string, ctx: any) => {
    const session = await getSessionFromCtx(ctx);
    if (!session || ctx.body?.updatePhoneNumber !== true) return;
    await pool.query(
      `UPDATE "user" u SET "phoneNumber" = NULL
        WHERE u."phoneNumber" = $1 AND u."id" <> $2 AND NOT COALESCE(u."phoneNumberVerified", false)
          AND NOT EXISTS (SELECT 1 FROM "landlord" l JOIN "landlord_verification" v ON v."landlordId" = l."id"
                           WHERE l."userId" = u."id" AND v."phoneVerificationStatus"::text = 'verified')`,
      [phone, session.user.id],
    );
  };
  /** Phone codes are only for someone logged in, checking a number for their own account. */
  const checkPhoneCode = async (ctx: any) => {
    const sending = ctx.path === '/phone-number/send-otp';
    if (!sending && ctx.path !== '/phone-number/verify') return;
    const session = await getSessionFromCtx(ctx);
    if (!session) throw new APIError('UNAUTHORIZED', { code: 'UNAUTHORIZED', message: 'Log in first.' });
    const { phoneNumber: phone, updatePhoneNumber, disableSession } = ctx.body ?? {};
    const user = session.user as typeof session.user & { phoneNumber?: string; phoneNumberVerified?: boolean };
    const mine = user.phoneNumber === phone;
    // Login codes and calls go to a checked number, so a log-in left open isn't enough to change it.
    if (user.phoneNumberVerified && !mine && !(await isConfirmed(ctx, session.session.id)))
      throw new APIError('FORBIDDEN', { code: 'CONFIRM_NEEDED', message: "Show it's you first.", by: (await hasPassword(ctx, user.id)) ? 'password' : 'email' });
    if (!sending) {
      if (updatePhoneNumber !== true && !(mine && disableSession === true))
        throw new APIError('BAD_REQUEST', { code: 'NOT_YOUR_NUMBER', message: 'Check this number from your own account.' });
      return;
    }
    // Refused by the number check below, so nothing is sent.
    if (!canReach(phone)) return;
    const wait =
      (await codeSends.take(`person:${session.user.id}`, CODES_A_DAY.person, 'day')) ||
      // Other countries cost much more to text.
      (phone.startsWith('+234') ? 0 : await codeSends.take(`abroad:${session.user.id}`, CODES_A_DAY.abroad, 'day')) ||
      (await codeSends.take(`address:${addressOf(ctx)}`, CODES_A_DAY.address, 'day')) ||
      (await codeSends.take(`number:${phone}`, CODES_A_DAY.number, 'day'));
    if (wait) throw tooMany('TOO_MANY_CODES', "You've asked for too many codes today. Try again tomorrow.", wait);
  };

  let authContext: Promise<any>;

  /**
   * Someone just proved an email is theirs. Until then anyone could have made the account, so only
   * the password typed in this same browser stays. Without one they can set a new one by email.
   */
  const keepOnlyTheirs = async (userId: string, theirs: OwnDetails | null) => {
    const { internalAdapter, adapter } = await authContext;
    await internalAdapter.deleteUserSessions(userId);
    if (!theirs) {
      await adapter.deleteMany({
        model: 'account',
        where: [{ field: 'userId', value: userId }, { field: 'providerId', value: 'credential' }],
      });
      return;
    }
    const accounts: { providerId: string }[] = await internalAdapter.findAccounts(userId);
    if (accounts.some((a) => a.providerId === 'credential')) await internalAdapter.updatePassword(userId, theirs.password);
    else await internalAdapter.linkAccount({ userId, providerId: 'credential', accountId: userId, password: theirs.password });
    if (theirs.person) await internalAdapter.updateUser(userId, theirs.person);
  };

  const auth = betterAuth({
    secret,
    disabledPaths: PATHS_OFF,
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // Checked again here, by route, so a route that is off stays off.
        if (ctx.request && (PATHS_OFF.includes(ctx.path) || !new URL(ctx.request.url).pathname.startsWith('/api/auth/')))
          throw new APIError('NOT_FOUND');
        // A number goes on an account only once a code sent to it is typed.
        if (ctx.request && ctx.path === '/sign-up/email' && ctx.body && 'phoneNumber' in ctx.body)
          throw new APIError('BAD_REQUEST', { code: 'PHONE_NUMBER_LATER', message: 'Add your phone number after you sign up.' });
        if (ctx.request && NAMES_IN.includes(ctx.path) && !(nameOk(ctx.body?.firstName) && nameOk(ctx.body?.lastName) && nameOk(ctx.body?.name, 2 * LONGEST_NAME + 1)))
          throw new APIError('BAD_REQUEST', { code: 'NAME_NOT_OK', message: NAME_WORDS });
        await checkPhoneCode(ctx);
        await countGuess(ctx);
        if (ctx.path === '/two-factor/send-otp') {
          const userId = await twoStepUser(ctx);
          const wait = userId ? await codeSends.take(`login:${userId}`, LOGIN_CODES_AN_HOUR, 'hour') : 0;
          if (wait) throw tooMany('TOO_MANY_CODES', "You've asked for too many codes. Try again in an hour.", wait);
        }
        if (ctx.path === CONFIRM_PATHS.sendCode) {
          const session = await getSessionFromCtx(ctx);
          const wait = session ? await codeSends.take(`confirm:${session.user.id}`, LOGIN_CODES_AN_HOUR, 'hour') : 0;
          if (wait) throw tooMany('TOO_MANY_CODES', "You've asked for too many codes. Try again in an hour.", wait);
        }
        const code = codeFrom(ctx);
        if (code) {
          const wait = await codeTries.start(...code);
          if (wait) throw tooMany('TOO_MANY_WRONG_CODES', 'Too many wrong codes. Try again later.', wait);
        }
        const login = loginFrom(ctx);
        if (!login) return;
        const wait = await loginTries.start(...login);
        if (wait) throw tooMany('TOO_MANY_WRONG_PASSWORDS', 'Too many wrong passwords. Try again later.', wait);
      }),
      after: createAuthMiddleware(async (ctx) => {
        const answer = ctx.context.returned;
        const guess = ctx.request && guesses.get(ctx.request);
        if (guess) {
          if (!isAPIError(answer)) {
            await guessTries.right(...guess);
            remember(ctx);
          } else if (WRONG_GUESS.includes(answer.body?.code ?? '')) await guessTries.wrong(...guess);
          else await guessTries.unused(...guess);
          return;
        }
        const code = codeFrom(ctx);
        if (code) {
          if (isAPIError(answer)) {
            if (!EMAILED_CODE_FAILED.includes(answer.body?.code ?? '')) return;
            throw new APIError('BAD_REQUEST', { code: 'INVALID_OTP', message: "That code doesn't work. Check it, or send a new one." });
          }
          await codeTries.right(...code);
          ctx.setHeader('set-cookie', ownDetailsCookie(''));
          return remember(ctx);
        }
        // The same answer for an email that already has an account, so this doesn't tell anyone who is on TuCasa.
        if (ctx.path === '/sign-up/email') {
          if (ctx.request && !isAPIError(answer)) ctx.setHeader('set-cookie', ownDetailsCookie(await ownDetails(ctx, true)));
          return;
        }
        if (ctx.path === '/phone-number/verify' && !isAPIError(answer)) {
          const session = await getSessionFromCtx(ctx);
          if (session) await useUpConfirmation(ctx, session.session.id);
          return;
        }
        const login = loginFrom(ctx);
        // Google, mostly.
        if (!login) return remember(ctx);
        if (!isAPIError(answer) || RIGHT_BUT_STOPPED.includes(answer.body?.code ?? '')) {
          await loginTries.right(...login);
          remember(ctx);
          // They go on to type the emailed code, perhaps in another browser than the one they signed up in.
          if (isAPIError(answer) && answer.body?.code === 'EMAIL_NOT_VERIFIED')
            ctx.setHeader('set-cookie', ownDetailsCookie(await ownDetails(ctx, false)));
          return;
        }
        if (answer.body?.code !== 'INVALID_EMAIL_OR_PASSWORD') return void (await loginTries.unused(...login));
        // The same for emails with no account, so this doesn't tell anyone who is on TuCasa.
        throw new APIError('UNAUTHORIZED', { ...answer.body, ...(await loginTries.wrong(...login)) });
      }),
    },
    user: {
      modelName: 'user',
      additionalFields: {
        firstName: {
          type: 'string',
          required: true,
        },
        lastName: {
          type: 'string',
          required: true,
        },
        dateOfBirth: {
          type: 'date',
          required: false,
        },
        occupation: { type: 'string', required: false },
        bio: { type: 'string', required: false },
        languages: { type: 'string', required: false },
        notificationPrefs: { type: 'string', required: false },

        // phoneNumber: {
        //   type: 'string',
        //   required: true,
        // },
      },
    },
    account: {
      // Google may join an account whose email was never proven: "create" below first drops everything unproven on it.
      accountLinking: { requireLocalEmailVerified: false },
    },
    session: {
      modelName: 'session',
      // The list of devices has to open however long ago someone logged in.
      freshAge: 0,
      // additionalFields: {
      //   pinVerified: {
      //     type: 'boolean',
      //     default: false,
      //   },
      // },
      multiSession: {
        enabled: true,
      },
    },
    database: pool,
    rateLimit: { customStorage: new RequestCounts() },
    advanced: {
      // Mail is only sent to emails that have an account, so waiting for it would say which ones do.
      backgroundTasks: { handler: (task) => void task.catch(() => undefined) },
      cookiePrefix: getCookiePrefix(),
      database: {
        generateId: () => crypto.randomUUID(),
      },
      crossSubDomainCookies: {
        enabled: true,
        domain: getCookieDomain(),
      },
      // Lax by default: the site and API share a registrable domain
      // (dev.tucasa.local / api.dev.tucasa.local, tucasa.com /
      // api.tucasa.com), so other websites can't make the browser send
      // these cookies. COOKIE_SAME_SITE=none is only for a frontend on
      // another domain (ngrok etc.).
      defaultCookieAttributes: {
        sameSite: getCookieSameSite(),
        secure: true,
      },

    },
    trustedOrigins: getAllowedOrigins(),
    databaseHooks: {
      account: {
        create: {
          // Google proves the email is theirs, just as the emailed code does.
          before: async (account) => {
            if (account.providerId === 'credential') return;
            const { internalAdapter } = await authContext;
            const user = await internalAdapter.findUserById(account.userId);
            if (user && !user.emailVerified) await keepOnlyTheirs(user.id, null);
          },
        },
      },
      user: {
        update: {
          before: async (changes, ctx) => {
            if (ctx?.path !== '/update-user') return;
            const userId = ctx.context.session?.user?.id;
            // better-auth passes `name: undefined` when the name wasn't sent.
            const sent = LOCKED_BY_ID.filter((k) => (changes as any)[k] !== undefined);
            if (!userId || !sent.length) return;
            // Compared with the saved account: the session can be a few minutes old.
            const { rows } = await pool.query(
              `SELECT u."name", u."firstName", u."lastName", u."dateOfBirth" FROM "user" u WHERE u."id" = $1 AND ${NAME_LOCKED}`,
              [userId],
            );
            const saved = rows[0];
            if (saved && sent.some((k) => !sameValue((changes as any)[k], saved[k])))
              throw new APIError('BAD_REQUEST', {
                code: 'NAME_LOCKED',
                message: 'Your name and date of birth match your ID, so they can only be changed by TuCasa Help.',
              });
          },
          // The number tenants and TuCasa call a landlord on is the one that was just checked.
          after: async (user) => {
            const { phoneNumber: phone, phoneNumberVerified } = user as { phoneNumber?: string; phoneNumberVerified?: boolean };
            if (!phone || !phoneNumberVerified) return;
            await pool.query(`UPDATE "landlord" SET "phoneNumber" = $1 WHERE "userId" = $2 AND "phoneNumber" IS DISTINCT FROM $1`, [phone, user.id]);
          },
        },
      },
      session: {
        create: {
          // requireEmailVerification only covers email/password sign-in.
          // This also stops phone-number sign-in and any other way of
          // creating a session for an unverified account. Admin
          // impersonation is still allowed.
          before: async (session, ctx) => {
            if (!ctx || (session as { impersonatedBy?: string }).impersonatedBy) {
              return;
            }
            const user = await ctx.context.internalAdapter.findUserById(
              session.userId,
            );
            if (user && !user.emailVerified) {
              throw new APIError('FORBIDDEN', {
                code: 'EMAIL_NOT_VERIFIED',
                message: 'Email not verified',
              });
            }
          },
        },
      },
    },
    emailAndPassword: {
      enabled: true,
      // Unverified accounts can't sign in (403 "Email not verified"), and
      // sign-up no longer signs the user in.
      requireEmailVerification: true,
      onPasswordReset: ({ user }) => loginTries.forget(user.email),
      // Whoever knew the old password is logged out too.
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: ({ user, url, token }) => mailService.sendPasswordResetEmail(user.email, url, token, user.name),
    },
    emailVerification: {
      // The /verify-email page asks for the code itself, so sign-up doesn't send a second one.
      sendOnSignUp: false,
      // The right code signs them in, as sign-up used to.
      autoSignInAfterVerification: true,
      beforeEmailVerification: async (user, request) => {
        // The code proves a new email. Someone who already has an account logs in with their password, and two-step if it's on.
        if (user.emailVerified) throw new APIError('BAD_REQUEST', { code: 'INVALID_OTP' });
        await keepOnlyTheirs(user.id, await readOwnDetails(request?.headers, secret, user.email));
      },
    },
    socialProviders: {
      google: {
        prompt: 'select_account',
        clientId: process.env.GOOGLE_CLIENT_ID || '',
        clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
      },
    },
    plugins: [
      // The guide to every log-in address, for development only.
      ...(process.env.NODE_ENV === 'production' ? [] : [openAPI()]),
      admin({
        ac,
        roles,
        defaultRole: Role.TENANT,
        adminRoles: [Role.ADMIN],
        defaultBanReason: 'Violation of terms of service',
        bannedUserMessage: 'Your account has been suspended',
      }),
      // phoneNumber(),

      jwt(),
      multiSession(),
      confirmMe((email, code, minutes) => mailService.sendCodeEmail(email, code, 'phone', minutes), CODE_MINUTES),
      emailOTP({
        otpLength: 6,
        expiresIn: CODE_MINUTES * 60,
        // codeTries stops them first. A lower number here would answer differently for emails that have an account.
        allowedAttempts: TRIES_ANYWHERE,
        disableSignUp: true,
        storeOTP: 'hashed',
        overrideDefaultEmailVerification: true,
        sendVerificationOTP: async ({ email, otp }) => {
          const { internalAdapter } = await authContext;
          const found = await internalAdapter.findUserByEmail(email);
          // Only the email says so: the page looks the same, so it doesn't tell anyone who is on TuCasa.
          if (found?.user.emailVerified) await mailService.sendHasAccountEmail(email, `${siteUrl()}/login`, `${siteUrl()}/forgot-password`);
          else await mailService.sendCodeEmail(email, otp, 'verify', CODE_MINUTES);
        },
      }),
      askStaffAfterGoogle(twoFactor({
        issuer: 'TuCasa',
        // guessTries limits wrong codes. This would also make the owner wait for tries made elsewhere.
        accountLockout: { enabled: false },
        otpOptions: {
          period: CODE_MINUTES,
          allowedAttempts: 5,
          storeOTP: 'hashed',
          sendOTP: async ({ user, otp }) => {
            const { phoneNumber: phone, phoneNumberVerified } = user as { phoneNumber?: string; phoneNumberVerified?: boolean };
            if (twilioService.canText && phone && phoneNumberVerified && canReach(phone)) await twilioService.text(phone, `${otp} is your TuCasa login code. Never share it with anyone.`);
            else await mailService.sendCodeEmail(user.email, otp, 'login', CODE_MINUTES);
          },
        },
      })),
      phoneNumber({
        // Full international form only, so one number can't be saved two ways.
        phoneNumberValidator: (phoneNumber) => canReach(phoneNumber),
        // Codes and numbers are never logged: anyone reading the logs could use them.
        // "Call me with the code instead" asks with this header.
        sendOTP: async ({ phoneNumber }, ctx) => {
          await twilioService.sendOTP(phoneNumber, ctx?.headers?.get('x-code-by') === 'call' ? 'call' : 'sms');
        },
        verifyOTP: async ({ phoneNumber, code }, ctx) => {
          try {
            const result = await twilioService.verifyOTP(phoneNumber, code);
            if (result.status !== 'approved') return false;
            await giveUpNumber(phoneNumber, ctx);
            return true;
          } catch (err) {
            // Twilio forgets a code once it runs out, is used, or was guessed at too often.
            if (err?.status === 404)
              throw new APIError('BAD_REQUEST', { code: 'OTP_EXPIRED', message: 'This code has expired' });
            if (err?.status === 429)
              throw new APIError('TOO_MANY_REQUESTS', { code: 'TOO_MANY_ATTEMPTS', message: 'Too many tries. Send a new code.' });
            throw err;
          }
        },
        allowedAttempts: 3,
      }),
    ],
    logger: {
      level: 'info',
      disabled: false,
    },
  });
  authContext = auth.$context;
  return auth;
};
