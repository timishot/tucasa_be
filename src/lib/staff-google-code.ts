import type { twoFactor } from 'better-auth/plugins';
import { isAPIError } from 'better-auth/api';
import { getAllowedOrigins } from '@/config/origins.config';
import { Role } from '@/common/enums/role.enum';

/** Coming back from Google, and logging in with what Google gave the page. */
const GOOGLE = ['/callback/:id', '/sign-in/social'];

/** Staff type their code after Google too. Everyone else's Google log-in is enough. */
export const staffFromGoogle = (ctx: any): boolean => GOOGLE.includes(ctx.path) && ctx.context.newSession?.user.role === Role.ADMIN;

/** better-auth only asks for the code after a password. This has it ask staff after Google in the same way, trusted devices included. */
export function askStaffAfterGoogle<T extends ReturnType<typeof twoFactor<any>>>(plugin: T): T {
  const [ask] = plugin.hooks.after;
  const handler = async (ctx: any) => {
    const result: any = await ask.handler(ctx);
    if (ctx.path !== '/callback/:id' || !result?.response?.twoFactorRedirect) return result;
    // They were being sent on to the site. They stop at its log-in page to type the code.
    const going = ctx.context.returned;
    if (!isAPIError(going)) throw new Error('Google log-in changed: nowhere to ask for the code');
    const main = getAllowedOrigins()[0];
    const to = new URL('/login?step=code', new URL(ctx.context.responseHeaders?.get('location') ?? '/', main));
    result.headers.set('location', to.href);
    return { ...result, response: going };
  };
  return { ...plugin, hooks: { ...plugin.hooks, after: [ask, { matcher: staffFromGoogle, handler }] } };
}
