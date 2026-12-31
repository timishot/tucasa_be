// modules/viewings/viewing-words.ts: how homes and people read in inspection lists.
import { Raw } from 'typeorm';
import { BookingStatus } from '@entities/booking/booking.entity';
import { Viewing, ViewingStatus } from '@entities/viewing/viewing.entity';
import { checkinWindow } from './viewing-rules';
import { Users } from '@database/entities';
import { Property } from '@entities/property/property.entity';
import { Role } from '@/common/enums/role.enum';
import { personName } from '@/common/utils/format';

const LISTING_LABEL: Record<string, string> = {
  house: 'House',
  apartment: 'Flat',
  duplex: 'Duplex',
  terrace: 'Terrace',
  bungalow: 'Bungalow',
  studio: 'Studio',
  self_contain: 'Self-contained',
  mini_flat: 'Mini flat',
  room: 'Room',
  hostel_room: 'Hostel room',
};

/** Properties have no title; show "Flat, Onike, Yaba". (propertyType is private/entire, not the kind of home.) */
export const homeLabel = (p: Property) =>
  [p.listingType ? LISTING_LABEL[p.listingType] ?? p.listingType : null, (p.street || p.address)?.split(',')[0], p.lga]
    .filter(Boolean)
    .join(', ') || 'Home';

/** "14 Oluwatuyi Street, South Gate, Akure", each part once. */
export const visitAddress = (p: Property) => {
  const parts = [p.street, p.address, p.lga, p.state].flatMap((x) => (x ?? '').split(',')).map((x) => x.trim()).filter(Boolean);
  return parts.filter((x, i) => parts.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i).join(', ');
};

/** Who staff can call. */
export const contact = (u?: Users | null) => ({ userId: u?.id ?? null, name: personName(u), phone: u?.phoneNumber || null });

/** The same for whoever shows a home. Landlords' numbers are often only on their landlord profile. */
export function hostContact(u: Users | null | undefined, p?: Property) {
  const isAgent = u?.role === Role.AGENT;
  const c = contact(u);
  return { ...c, phone: c.phone ?? (isAgent ? null : p?.landlord?.phoneNumber || null), isAgent };
}

/** One day, in milliseconds. */
export const DAY = 86_400_000;

/** Times that are taken, or may be once someone pays. */
export const HOLDS_A_TIME = [ViewingStatus.AWAITING_PAYMENT, ViewingStatus.REQUESTED, ViewingStatus.CONFIRMED];

export const JUST_CHANGED = 'This inspection has just changed. Refresh the page and try again.';

/** An inspection as the website gets it. The code only goes to its own tenant. */
export function visitView(v: Viewing, opts: { withCode?: boolean } = {}) {
  const { checkinCode, tenant, property, booking, ...rest } = v;
  return {
    ...rest,
    checkin: checkinWindow(v.startsAt, new Date()),
    ...(opts.withCode && { checkinCode }),
    ...(booking && { payBy: booking.status === BookingStatus.CONFIRMED ? booking.paymentWindowExpiresAt : null }),
    tenant: tenant ? { id: tenant.id, name: tenant.name, image: tenant.image || null } : undefined,
    property: property ? { id: property.id, label: homeLabel(property), status: property.status } : undefined,
  };
}

/** The database works out the age, so the server's time zone can't skew it. */
export function olderThan(minutes: number) {
  return Raw((column) => `${column} < now() - make_interval(mins => :minutes)`, { minutes });
}
