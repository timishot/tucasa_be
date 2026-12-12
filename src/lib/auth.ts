// import { Plan } from '@/database/entities';
import { MailService } from '@/modules/mail/mail.service';
import { TwilioService } from '@/modules/twilio/twilio.service';
import { betterAuth } from 'better-auth';
import { APIError } from 'better-auth/api';
import {
  admin,
  openAPI,
  jwt,
  multiSession,
  phoneNumber,
} from 'better-auth/plugins';
import { Pool } from 'pg';

import { Role } from '@/common/enums/role.enum';
import { ac, roles } from '@/lib/permissions';
import {
  getAllowedOrigins,
  getCookieDomain,
  getCookieSameSite,
} from '@/config/origins.config';

export { Role };


export const createAuthConfig = (
  mailService: MailService,
  twilioService: TwilioService,
) =>
  betterAuth({
    // Signs session cookies and encrypts the JWT plugin's keys. Without it
    // better-auth falls back to a public default, so refuse to start.
    secret: (() => {
      const secret = process.env.BETTER_AUTH_SECRET;
      if (!secret || secret.length < 32) {
        throw new Error(
          'BETTER_AUTH_SECRET must be set (at least 32 random characters)',
        );
      }
      return secret;
    })(),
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
    database: new Pool({
      host: process.env.POSTGRESQL_HOST || 'localhost',
      port: Number(process.env.POSTGRESQL_PORT) || 5432,
      user: process.env.POSTGRESQL_USERNAME || 'localdev',
      password: process.env.POSTGRESQL_PASSWORD || 'localdevpassword',
      database: process.env.POSTGRESQL_DATABASE || 'tu_casa_dev',
    }),
    advanced: {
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
      // The frontend's /verify-email page sends the email itself on load,
      // so don't send a second one at sign-up.
      sendOnSignUp: false,
      // Clicking the link signs the user in, as sign-up used to.
      autoSignInAfterVerification: true,
      sendVerificationEmail: async (data, request) => {
        try {
          console.log('Sending email verification to:', data.user.email);
          await mailService.sendEmailVerificationEmail(
            data.user.email,
            data.url,
            data.user.name,
          );
          console.log('Email verification sent.');
        } catch (error) {
          console.error('Failed to send email verification:', error);
          throw error;
        }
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
      phoneNumber({
        sendOTP: async ({ phoneNumber, code }, ctx) => {
          console.log(`Sending OTP ${code} to phone number ${phoneNumber}`);
          await twilioService.sendOTP(phoneNumber);
        },
        verifyOTP: async ({ phoneNumber, code }, ctx) => {
          console.log(`Verifying OTP ${code} for phone number ${phoneNumber}`);
          const verificationResult = await twilioService.verifyOTP(
            phoneNumber,
            code,
          );
          if (verificationResult.status === 'approved') {
            console.log('OTP verified successfully');
            return true;
          } else {
            console.log('OTP verification failed:', verificationResult);
            return false;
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
