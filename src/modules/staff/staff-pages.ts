// modules/staff/staff-pages.ts: which staff pages each role can open. The website's menu and the server both use it.
import type { StaffMember } from '@entities/staff/staff-member.entity';

export type StaffPage =
  | 'dashboard' | 'calendar' | 'visit_times'
  | 'bookings' | 'payments' | 'payouts' | 'refunds' | 'ledger'
  | 'users' | 'landlords' | 'verifications'
  | 'agents' | 'applications' | 'requests' | 'codes' | 'commissions'
  | 'properties' | 'pricing' | 'settings'
  // Opened from the dashboard, not the menu.
  | 'visits' | 'flags' | 'repairs' | 'renewals' | 'missed' | 'reviews' | 'caution' | 'help' | 'reports';

type Seat = Pick<StaffMember, 'role' | 'cityLead' | 'headOfOps'>;

const OPS: StaffPage[] = ['dashboard', 'calendar', 'visit_times', 'bookings', 'users', 'landlords', 'agents', 'applications', 'requests', 'properties', 'visits', 'flags', 'repairs', 'renewals', 'missed'];
const LOOK: StaffPage[] = [
  'dashboard', 'calendar', 'bookings', 'payments', 'payouts', 'refunds', 'ledger', 'users', 'landlords', 'verifications', 'agents', 'applications', 'requests', 'codes', 'commissions',
  'properties', 'pricing', 'visits', 'flags', 'repairs', 'renewals', 'missed', 'reviews', 'caution',
];

export function pagesOf(s: Seat): StaffPage[] {
  switch (s.role) {
    case 'super_admin':
      return [...LOOK, 'settings', 'help', 'reports', 'visit_times'];
    case 'ops':
      return s.headOfOps ? [...OPS, 'payments', 'payouts', 'refunds', 'settings'] : OPS;
    case 'finance':
      return ['dashboard', 'calendar', 'bookings', 'payments', 'payouts', 'refunds', 'ledger', 'commissions'];
    case 'support':
      return ['dashboard', 'bookings', 'refunds', 'users', 'landlords', 'verifications', 'missed', 'reviews', 'caution', 'help', 'reports'];
    // People's messages to TuCasa stay with the people who answer them.
    default:
      return LOOK;
  }
}
