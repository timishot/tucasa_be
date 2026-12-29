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

/** Roles that move money, approve refunds or change staff. A second Super admin agrees first, and they log in with a code too. */
export const highRole = (s: Pick<Seat, 'role' | 'headOfOps'>): 'super_admin' | 'finance' | 'head_of_ops' | null =>
  s.role === 'super_admin' || s.role === 'finance' ? s.role : s.role === 'ops' && s.headOfOps ? 'head_of_ops' : null;

/** Everyone with such a role, however long they've had it. On a developer's computer, only those marked when they got it: codes may not be sent there. */
export const needsTwoStep = (m: StaffMember): boolean =>
  (m.needsTwoStep || (process.env.NODE_ENV !== 'development' && !!highRole(m))) && !m.user?.twoFactorEnabled;
