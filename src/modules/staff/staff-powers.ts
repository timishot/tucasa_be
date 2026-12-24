// modules/staff/staff-powers.ts: what each staff role can do. The same table is on Settings > Roles.
import type { StaffMember } from '@entities/staff/staff-member.entity';

export type StaffPower =
  | 'cancel_booking'
  /** Payouts, refunds and the ledger. */
  | 'money'
  | 'home_checks'
  | 'flags'
  | 'identity'
  | 'suspend'
  /** Agents, invites and requests for one. */
  | 'agents'
  /** Hand out visits and flags in their zones. */
  | 'assign'
  /** Tenants', landlords' and agents' messages. */
  | 'support'
  | 'ops_staff'
  /** Other staff, roles, fees, open areas and payments settings. */
  | 'settings';

type Seat = Pick<StaffMember, 'role' | 'cityLead' | 'headOfOps' | 'zoneIds'>;

const OPS: StaffPower[] = ['cancel_booking', 'home_checks', 'flags', 'suspend', 'agents'];

export function powersOf(s: Seat): StaffPower[] {
  switch (s.role) {
    case 'super_admin':
      return [...OPS, 'money', 'identity', 'assign', 'support', 'ops_staff', 'settings'];
    case 'ops':
      if (s.headOfOps) return [...OPS, 'assign', 'ops_staff'];
      return s.cityLead ? [...OPS, 'assign'] : OPS;
    case 'finance':
      return ['money', 'cancel_booking'];
    case 'support':
      return ['identity', 'support'];
    default:
      return [];
  }
}

/** The zones they see, or null for all of them. */
export const zonesSeen = (s: Seat): string[] | null =>
  s.role === 'super_admin' || s.role === 'finance' || s.role === 'read_only' || s.headOfOps || !s.zoneIds.length ? null : s.zoneIds;

export const covers = (s: Seat, zoneId: string | null): boolean => {
  const seen = zonesSeen(s);
  return !seen || (!!zoneId && seen.includes(zoneId));
};

/** "City lead", "Head of ops", "Ops" */
export function roleName(s: Seat): string {
  if (s.role === 'ops') return s.headOfOps ? 'Head of ops' : s.cityLead ? 'City lead' : 'Ops';
  return { super_admin: 'Super admin', finance: 'Finance', support: 'Support', read_only: 'Read-only' }[s.role];
}

/** People who can move money or change staff sign in with a code too. */
export const needsTwoStep = (m: StaffMember): boolean => m.needsTwoStep && !m.user?.twoFactorEnabled;
