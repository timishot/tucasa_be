import { createHmac, randomInt, timingSafeEqual } from 'node:crypto';
import { APIError, createAuthEndpoint, sessionMiddleware } from 'better-auth/api';
import { z } from 'zod';

/** Minutes a "yes, it's me" lasts: enough to get a code on the new phone too. */
const CONFIRMED_MINUTES = 30;
const inMinutes = (n: number) => new Date(Date.now() + n * 60_000);
const confirmedKey = (sessionId: string) => `confirmed:${sessionId}`;
const codeKey = (userId: string) => `confirm-code:${userId}`;

export const CONFIRM_PATHS = { password: '/confirm-me/password', sendCode: '/confirm-me/send-code', code: '/confirm-me/code' };

export async function hasPassword(ctx: any, userId: string): Promise<boolean> {
  const accounts: { providerId: string; password?: string | null }[] = await ctx.context.internalAdapter.findAccounts(userId);
  return accounts.some((a) => a.providerId === 'credential' && !!a.password);
}

/** Whether this log-in was confirmed a short while ago. */
export async function isConfirmed(ctx: any, sessionId: string): Promise<boolean> {
  const row = await ctx.context.internalAdapter.findVerificationValue(confirmedKey(sessionId));
  return !!row && row.expiresAt > new Date();
}

/** Each confirmation is for one change. */
export const useUpConfirmation = (ctx: any, sessionId: string) => ctx.context.internalAdapter.deleteVerificationByIdentifier(confirmedKey(sessionId));

async function confirm(ctx: any) {
  const { session } = ctx.context.session;
  await useUpConfirmation(ctx, session.id);
  await ctx.context.internalAdapter.createVerificationValue({ identifier: confirmedKey(session.id), value: session.userId, expiresAt: inMinutes(CONFIRMED_MINUTES) });
  return ctx.json({ status: true });
}

/**
 * Someone logged in shows it's really them before a change that matters: with their password, or
 * with an emailed code if they only log in with Google. Wrong tries are counted in auth.ts.
 */
export const confirmMe = (sendCode: (email: string, code: string, minutes: number) => Promise<void>, minutes: number) => {
  const hash = (ctx: any, code: string) => createHmac('sha256', ctx.context.secret).update(`${codeKey(ctx.context.session.user.id)}:${code}`).digest('hex');
  return {
    id: 'confirm-me',
    endpoints: {
      confirmWithPassword: createAuthEndpoint(CONFIRM_PATHS.password, { method: 'POST', body: z.object({ password: z.string() }), use: [sessionMiddleware] }, async (ctx) => {
        await ctx.context.password.checkPassword(ctx.context.session.user.id, ctx as never);
        return confirm(ctx);
      }),
      sendConfirmCode: createAuthEndpoint(CONFIRM_PATHS.sendCode, { method: 'POST', use: [sessionMiddleware] }, async (ctx) => {
        const { user } = ctx.context.session;
        if (await hasPassword(ctx, user.id)) throw new APIError('BAD_REQUEST', { code: 'PASSWORD_NEEDED', message: 'Use your password.' });
        const code = String(randomInt(1_000_000)).padStart(6, '0');
        await ctx.context.internalAdapter.deleteVerificationByIdentifier(codeKey(user.id));
        await ctx.context.internalAdapter.createVerificationValue({ identifier: codeKey(user.id), value: hash(ctx, code), expiresAt: inMinutes(minutes) });
        await ctx.context.runInBackgroundOrAwait(sendCode(user.email, code, minutes));
        return ctx.json({ status: true });
      }),
      confirmWithCode: createAuthEndpoint(CONFIRM_PATHS.code, { method: 'POST', body: z.object({ code: z.string() }), use: [sessionMiddleware] }, async (ctx) => {
        const { user } = ctx.context.session;
        const row = await ctx.context.internalAdapter.findVerificationValue(codeKey(user.id));
        if (!row || row.expiresAt < new Date()) throw new APIError('BAD_REQUEST', { code: 'OTP_EXPIRED', message: 'This code has expired.' });
        if (!timingSafeEqual(Buffer.from(row.value), Buffer.from(hash(ctx, ctx.body.code)))) throw new APIError('BAD_REQUEST', { code: 'INVALID_CODE', message: "That code doesn't match." });
        await ctx.context.internalAdapter.deleteVerificationByIdentifier(codeKey(user.id));
        return confirm(ctx);
      }),
    },
  };
};
