// modules/viewings/viewing-words.ts: how homes and people read in inspection lists.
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
