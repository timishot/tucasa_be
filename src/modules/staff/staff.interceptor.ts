import { BadRequestException, CallHandler, ExecutionContext, ForbiddenException, Injectable, NestInterceptor, NotFoundException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable, tap } from 'rxjs';
import { Role } from '@/common/enums/role.enum';
import { STAFF_CAN, type StaffRule } from './staff-can';
import { isId, looksUpById, StaffItemsService } from './staff-items.service';
import { pagesOf } from './staff-pages';
import { needsTwoStep, powersOf, roleName, zonesSeen } from './staff-powers';
import { StaffService } from './staff.service';

/**
 * Checks every request from a TuCasa staff account against their role and zones, and writes
 * what they did in the activity log. An interceptor, so it always runs after sign-in is checked.
 */
@Injectable()
export class StaffInterceptor implements NestInterceptor {
  constructor(
    private readonly reflector: Reflector,
    private readonly staff: StaffService,
    private readonly items: StaffItemsService,
  ) {}

  async intercept(context: ExecutionContext, next: CallHandler): Promise<Observable<unknown>> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest();
    if (req.user?.role !== Role.ADMIN) return next.handle();

    const on = [context.getHandler(), context.getClass()];
    const forStaff = (this.reflector.getAllAndOverride<string[]>('ROLES', on) ?? []).includes(Role.ADMIN);
    const looking = req.method === 'GET' || req.method === 'HEAD';
    const onRoute = this.reflector.get<StaffRule>(STAFF_CAN, context.getHandler());
    const onClass = this.reflector.get<StaffRule>(STAFF_CAN, context.getClass());
    // A rule on the whole controller is about changing things. Looking at something everyone can open only needs the zone.
    const said = onRoute ?? (onClass?.power && looking ? (forStaff ? undefined : { ...onClass, power: null, did: undefined }) : onClass);
    // Routes for everyone, such as my own profile or signing out.
    if (!said && !forStaff) return next.handle();

    // A staff route that doesn't say who it's for is for Super admins, whether it shows or changes something.
    const rule: StaffRule = said ?? { power: 'settings' };
    const me = await this.staff.of(req.user);
    req.staff = me;
    // A password alone shows nothing and changes nothing.
    if (needsTwoStep(me) && !rule.beforeTwoStep) throw new ForbiddenException({ code: 'TWO_STEP_NEEDED', message: 'Turn on two-step login first' });
    if (rule.power && ![rule.power].flat().some((p) => powersOf(me).includes(p))) throw new ForbiddenException(`Your role, ${roleName(me)}, can't do this`);

    if (rule.page && ![rule.page].flat().some((p) => pagesOf(me).includes(p))) throw new ForbiddenException({ code: 'NOT_YOUR_PAGE', message: `Your role, ${roleName(me)}, can't see this` });

    const id = rule.item ? (req.params?.[rule.param ?? 'id'] ?? req.body?.[rule.param ?? 'id'] ?? null) : null;
    const named = rule.item && looksUpById(rule.item) && id !== null;
    if (named && !isId(id)) throw new BadRequestException('That link is not right');
    // Looked up first: some actions remove the thing itself.
    const item = rule.item ? await this.items.find(rule.item, id) : null;
    const seen = zonesSeen(me);
    // Its zone isn't known, so it can't be let through for staff who only have some zones.
    if (seen && named && !item) throw new NotFoundException('Nothing here with this link');
    if (seen && item?.zoneIds.length && !item.zoneIds.some((z) => seen.includes(z))) throw await this.staff.notYourZone(me, item.zoneIds[0], item.name);

    return next.handle().pipe(
      tap((result) => {
        const did = rule.did?.({ name: item?.name ?? '', part: item?.part ?? '', body: req.body ?? {}, result });
        if (!did) return;
        const why = rule.why ? String(req.body?.[rule.why] ?? '').trim() : '';
        void this.staff.log(
          me,
          { did, itemType: item?.homeId ? 'home' : (rule.item ?? 'setting'), itemId: item?.homeId ?? id, item: item?.name ?? null, why: why || null, zoneId: item?.zoneIds[0] ?? null },
          rule.oncePerHour,
        );
      }),
    );
  }
}
