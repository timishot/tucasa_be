// modules/approvals/approval-rules.ts: which actions need a second person, and who that is. Shown on Settings > Approvals.
import type { ApprovalKind } from '@entities/staff/approval.entity';
import type { StaffMember } from '@entities/staff/staff-member.entity';

export const REFUND_LIMIT_KOBO = 1_000_000_00;
export const PAYOUT_BATCH_LIMIT_KOBO = 20_000_000_00;
/** A home's own service fee can't go below this. */
export const LOWEST_OWN_RATE = 7;

type Seat = Pick<StaffMember, 'role' | 'headOfOps' | 'active'>;
type Approver = 'head' | 'super' | 'finance';

export const APPROVALS: Record<ApprovalKind, { label: string; what: string; raisedBy: string; by: Approver }> = {
  refund: { label: 'Refund', what: 'Refund over ₦1,000,000', raisedBy: 'Finance', by: 'head' },
  payouts: { label: 'Payout batch', what: 'Payout batch over ₦20,000,000', raisedBy: 'Finance', by: 'super' },
  bank_account: { label: 'Bank account', what: "Change to a landlord's or agent's payout account", raisedBy: 'Support or Ops', by: 'finance' },
  fee: { label: 'Fee change', what: 'Change to the service fee', raisedBy: 'Super admin', by: 'super' },
  own_rate: { label: 'Own rate', what: "A home's own service fee", raisedBy: 'City lead', by: 'head' },
  removal: { label: 'Removal', what: 'Removing a home for good', raisedBy: 'Ops', by: 'head' },
  access: { label: 'Staff access', what: 'Giving Super admin, Finance or Head of ops access, or removing a Super admin', raisedBy: 'Super admin', by: 'super' },
  settlement: { label: 'Settlement account', what: "Change to TuCasa's settlement account", raisedBy: 'Super admin', by: 'super' },
};

export const APPROVER_NAME: Record<Approver, string> = { head: 'Head of ops', super: 'a Super admin', finance: 'Finance' };

/** Super admins can approve everything they didn't ask for themselves. */
export const mayApprove = (s: Seat, kind: ApprovalKind): boolean =>
  s.active && (s.role === 'super_admin' || (APPROVALS[kind].by === 'head' && s.role === 'ops' && s.headOfOps) || (APPROVALS[kind].by === 'finance' && s.role === 'finance'));
