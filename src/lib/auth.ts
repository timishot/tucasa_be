// import { Plan } from '@/database/entities';
import { MailService } from '@/modules/mail/mail.service';
import { TwilioService } from '@/modules/twilio/twilio.service';
import { betterAuth } from 'better-auth';
import { APIError, createAuthMiddleware, getIp, isAPIError } from 'better-auth/api';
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
import { LoginTries, TRIES_ANYWHERE } from '@/lib/login-tries';
import { ownDetails, ownDetailsCookie, readOwnDetails, type OwnDetails } from '@/lib/own-details';
import { ac, roles } from '@/lib/permissions';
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
    password: process.env.POSTGRESQL_PASSWORD || 'localdevpassword',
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
  /** Whose password is being tried and from where, or null if this isn't a log-in. */
  const loginFrom = (ctx: any): [string, string | null] | null => {
    if (ctx.path !== '/sign-in/email') return null;
    const { email, password } = ctx.body ?? {};
    if (typeof email !== 'string' || typeof password !== 'string') return null;
    const from = ctx.request ?? ctx.headers;
    return [email, from ? getIp(from, ctx.context.options) : null];
  };

  /** Each code allows 5 guesses; this also stops many sent at the same moment, or spread over many codes. */
  const codeTries = new LoginTries(pool, secret, TRIES_ANYWHERE);
  const codeFrom = (ctx: any): [string, string | null] | null => {
    if (ctx.path !== '/email-otp/verify-email' || typeof ctx.body?.email !== 'string') return null;
    const from = ctx.request ?? ctx.headers;
    return [`code:${ctx.body.email}`, from ? getIp(from, ctx.context.options) : null];
  };

  let authContext: Promise<any>;

  /**
   * Someone just proved an email is theirs. Until then anyone could have made the account, so only
   * the password typed in this same browser stays. Without one they can set a new one by email.
   */
  const keepOnlyTheirs = async (userId: string, theirs: OwnDetails | null) => {
    const { internalAdapter, adapter } = await authContext;
    await internalAdapter.deleteSessions(userId);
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
        const code = codeFrom(ctx);
        if (code) {
          const wait = await codeTries.start(...code);
          if (wait)
            throw new APIError(
              'TOO_MANY_REQUESTS',
              { code: 'TOO_MANY_ATTEMPTS', message: 'Too many wrong codes. Try again later.' },
              { 'X-Retry-After': String(wait) },
            );
        }
        const login = loginFrom(ctx);
        if (!login) return;
        const wait = await loginTries.start(...login);
        if (wait)
          throw new APIError(
            'TOO_MANY_REQUESTS',
            { code: 'TOO_MANY_WRONG_PASSWORDS', message: 'Too many wrong passwords. Try again later.' },
            { 'X-Retry-After': String(wait) },
          );
      }),
      after: createAuthMiddleware(async (ctx) => {
        const answer = ctx.context.returned;
        const code = codeFrom(ctx);
        if (code) {
          if (isAPIError(answer)) return;
          await codeTries.right(...code);
          return void ctx.setHeader('set-cookie', ownDetailsCookie(''));
        }
        // The same answer for an email that already has an account, so this doesn't tell anyone who is on TuCasa.
        if (ctx.path === '/sign-up/email') {
          if (ctx.request && !isAPIError(answer)) ctx.setHeader('set-cookie', ownDetailsCookie(await ownDetails(ctx, true)));
          return;
        }
        const login = loginFrom(ctx);
        if (!login) return;
        // 403 is a right password on an account that can't log in: suspended, or its email isn't checked yet.
        if (!isAPIError(answer) || answer.statusCode === 403) {
          await loginTries.right(...login);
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
    session: {
      modelName: 'session',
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
    advanced: {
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
              `SELECT u."name", u."firstName", u."lastName", u."dateOfBirth"
                 FROM "identity_checks" c JOIN "user" u ON u."id" = c."userId"
                WHERE c."userId" = $1 AND c."status" IN ('pending', 'verified')`,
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
      async sendResetPassword(data, request) {
        try {
          console.log('Sending password reset email to:', data.user.email);
          await mailService.sendPasswordResetEmail(
            data.user.email,
            data.url,
            data.token,
            data.user.name,
          );
          console.log('Password reset email sent.');
        } catch (error) {
          console.error('Failed to send password reset email:', error);
          throw error;
        }
      },
    },
    emailVerification: {
      // The /verify-email page asks for the code itself, so sign-up doesn't send a second one.
      sendOnSignUp: false,
      // The right code signs them in, as sign-up used to.
      autoSignInAfterVerification: true,
      beforeEmailVerification: async (user, request) => {
        if (!user.emailVerified) await keepOnlyTheirs(user.id, await readOwnDetails(request?.headers, secret, user.email));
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
      openAPI(),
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
      emailOTP({
        otpLength: 6,
        expiresIn: CODE_MINUTES * 60,
        allowedAttempts: 5,
        disableSignUp: true,
        storeOTP: 'hashed',
        overrideDefaultEmailVerification: true,
        sendVerificationOTP: async ({ email, otp }) => mailService.sendCodeEmail(email, otp, 'verify', CODE_MINUTES),
      }),
      twoFactor({
        issuer: 'TuCasa',
        otpOptions: {
          period: CODE_MINUTES,
          allowedAttempts: 5,
          storeOTP: 'hashed',
          sendOTP: async ({ user, otp }) => {
            const { phoneNumber: phone, phoneNumberVerified } = user as { phoneNumber?: string; phoneNumberVerified?: boolean };
            if (twilioService.canText && phone && phoneNumberVerified) await twilioService.text(phone, `${otp} is your TuCasa login code. Never share it with anyone.`);
            else await mailService.sendCodeEmail(user.email, otp, 'login', CODE_MINUTES);
          },
        },
      }),
      phoneNumber({
        // Full international form only, so one number can't be saved two ways.
        phoneNumberValidator: (phoneNumber) => /^\+[1-9]\d{9,14}$/.test(phoneNumber),
        // Codes and numbers are never logged: anyone reading the logs could use them.
        // "Call me with the code instead" asks with this header.
        sendOTP: async ({ phoneNumber }, ctx) => {
          await twilioService.sendOTP(phoneNumber, ctx?.headers?.get('x-code-by') === 'call' ? 'call' : 'sms');
        },
        verifyOTP: async ({ phoneNumber, code }) => {
          try {
            const result = await twilioService.verifyOTP(phoneNumber, code);
            return result.status === 'approved';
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
