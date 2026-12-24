import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { StaffMember } from '@entities/staff/staff-member.entity';
import { zonesSeen } from './staff-powers';

/** The signed-in staff member. Set by StaffInterceptor, so only on staff routes. */
export const Me = createParamDecorator((_: unknown, ctx: ExecutionContext): StaffMember => ctx.switchToHttp().getRequest().staff);

/** The zones they see, or null for all of them. */
export const MyZones = createParamDecorator((_: unknown, ctx: ExecutionContext): string[] | null => {
  const me = ctx.switchToHttp().getRequest().staff;
  return me ? zonesSeen(me) : null;
});
