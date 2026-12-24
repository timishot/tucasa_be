// modules/notifications/notice-switches.ts: messages TuCasa can stop for everyone, on Settings > Notifications.
export type SwitchChannel = 'email' | 'sms' | 'app';

export interface NoticeKind {
  key: string;
  label: string;
  to: string;
  /** Channels this message really goes out on. */
  channels: SwitchChannel[];
  staff?: true;
  /** How the notices it covers are keyed. */
  starts?: string[];
}

export const NOTICE_KINDS: NoticeKind[] = [
  { key: 'request', label: 'Booking request', to: 'Landlord, or the agent who runs the home', channels: ['email', 'app'] },
  { key: 'answered', label: 'Landlord said yes or no', to: 'Tenant', channels: ['email', 'sms', 'app'], starts: ['answered:'] },
  { key: 'paid', label: 'Payment received', to: 'Tenant', channels: ['email', 'app'], starts: ['paid:'] },
  { key: 'payout', label: 'Payout sent', to: 'Landlord and agent', channels: ['email', 'app'] },
  { key: 'check_in', label: 'Inspection is about to start', to: 'Whoever shows the home', channels: ['email', 'app'], starts: ['showing-soon:'] },
  { key: 'pay_soon', label: 'Time to pay is running out', to: 'Tenant', channels: ['email', 'sms', 'app'], starts: ['pay-soon:'] },
  { key: 'listing', label: 'Listing approved or sent back', to: 'Landlord or agent', channels: ['email', 'app'], starts: ['listing:'] },
  { key: 'refund', label: 'Refund decided', to: 'Tenant', channels: ['email', 'app'], starts: ['refund:', 'refund-case:'] },
  { key: 'staff_refund', label: 'Refund over ₦1,000,000 waiting', to: 'Head of ops and Super admins', channels: ['email'], staff: true },
  { key: 'staff_payouts', label: 'Payout batch over ₦20,000,000 waiting', to: 'Super admins', channels: ['email'], staff: true },
  { key: 'staff_payout_failed', label: 'Payout failed', to: 'Finance', channels: ['email'], staff: true },
  { key: 'staff_flag', label: 'Flag raised on a home', to: 'City lead of that zone', channels: ['email'], staff: true },
];

export type Switches = Record<string, Record<string, boolean>>;

let saved: Switches = {};

/** Read from the settings when the server starts, every minute, and when someone saves them. */
export const useSwitches = (s: Switches | null | undefined) => {
  saved = s ?? {};
};

export const sends = (kind: string | null | undefined, channel: SwitchChannel): boolean => !kind || saved[kind]?.[channel] !== false;

export const kindOfNotice = (key: string): string | null => NOTICE_KINDS.find((k) => k.starts?.some((s) => key.startsWith(s)))?.key ?? null;
