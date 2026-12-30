import { SetMetadata } from '@nestjs/common';
import type { StaffPage } from './staff-pages';
import type { StaffPower } from './staff-powers';

/** What staff act on. Decides how it's called in the log and which zones it's in. */
export type StaffItem =
  | 'home'
  | 'home_costs'
  | 'home_fee'
  | 'booking'
  | 'user'
  | 'landlord'
  | 'agent'
  | 'agent_request'
  | 'assignment'
  | 'code'
  | 'payment'
  | 'allocation'
  | 'payout'
  | 'refund'
  | 'refund_case'
  | 'bank_change'
  | 'flag'
  | 'charge_report'
  | 'inspection'
  | 'missed'
  | 'pause'
  | 'repair'
  | 'review'
  | 'living'
  | 'staff'
  | 'area'
  | 'setting';

export interface Did {
  /** "Ada Okafor", "2-bed flat in Yaba" */
  name: string;
  /** The part of it that was changed, as it was before: "Parking fee" */
  part: string;
  body: Record<string, any>;
  result: any;
}

export interface StaffRule {
  /** One of these is enough. Null: any staff member. */
  power: StaffPower | StaffPower[] | null;
  item?: StaffItem;
  /** Only roles with this page in their menu, or one of these. */
  page?: StaffPage | StaffPage[];
  /** The route parameter that holds the item's id. */
  param?: string;
  /** One line for the activity log. Left out when the service writes its own. */
  did?: (d: Did) => string | null;
  /** The body field with their reason. */
  why?: string;
  /** For pages that save themselves while someone types: the same line is written once an hour. */
  oncePerHour?: boolean;
  /** Works before they turn on the two-step login their role needs. */
  beforeTwoStep?: boolean;
}

export const STAFF_CAN = 'STAFF_CAN';

/**
 * Which staff may use this route, and what the log says once they have.
 * Staff routes that don't say are for Super admins only.
 */
export const StaffCan = (power: StaffPower | StaffPower[], rule: Omit<StaffRule, 'power'> = {}) => SetMetadata(STAFF_CAN, { ...rule, power } satisfies StaffRule);

/** Any staff member may use this route: it decides for itself, or only shows things. */
export const AnyStaff = (rule: Omit<StaffRule, 'power'> = {}) => SetMetadata(STAFF_CAN, { ...rule, power: null } satisfies StaffRule);

/** Shown to roles that have this page. */
export const Sees = (page: StaffPage | StaffPage[], rule: Omit<StaffRule, 'power' | 'page'> = {}) => SetMetadata(STAFF_CAN, { ...rule, page, power: null } satisfies StaffRule);
