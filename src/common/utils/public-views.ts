import type { MarketItem } from '@entities/marketplace/market-item.entity';
import { Role } from '@/common/enums/role.enum';
import { PropertyStatus, type Property } from '@entities/property/property.entity';

// Public projections of user-related records.
//
// Several endpoints return entities with their `user` relation loaded. The
// full user row holds private data (email, phone, date of birth, ban state),
// so anyone who is not an admin or the record's owner gets these subsets.

/** Fields of a user that any signed-in user may see. */
export function toPublicUser<
  T extends {
    id: string;
    firstName?: string | null;
    lastName?: string | null;
    name?: string | null;
    image?: string | null;
    role?: string | null;
  },
>(user: T | null | undefined) {
  if (!user) return user ?? null;
  return {
    id: user.id,
    firstName: user.firstName ?? null,
    lastName: user.lastName ?? null,
    name: user.name ?? null,
    image: user.image ?? null,
    role: user.role ?? null,
  };
}

/** Fields of a landlord profile that any signed-in user may see. */
export function toPublicLandlord(landlord: any) {
  if (!landlord) return landlord ?? null;
  return {
    id: landlord.id,
    userId: landlord.userId,
    type: landlord.type,
    /** What tenants see an agency as. */
    businessName: landlord.type === 'agency' ? (landlord.businessName ?? null) : null,
    status: landlord.status,
    verifiedAt: landlord.verifiedAt ?? null,
    createdAt: landlord.createdAt,
    ...(landlord.user !== undefined
      ? { user: toPublicUser(landlord.user), about: landlord.user?.bio ?? null, languages: landlord.user?.languages ?? null }
      : {}),
  };
}

/** Rounds a coordinate to about 500 m, so others see the area but not the gate. */
const roughly = (n: unknown) => (typeof n === 'number' ? Math.round(n * 200) / 200 : n);

/** What someone who isn't logged in may see of a home. Anything not listed here stays private, new columns too. */
const OPEN_TO_ALL = ['id', 'status', 'title', 'lga', 'state', 'country', 'listingType', 'propertyType', 'price', 'currency', 'period', 'verifiedAt', 'publishedAt', 'createdAt', 'updatedAt', 'nearby', 'spaceOverview', 'area', 'amenities', 'rentalConditions'] as const;

/** What anyone logged in may see on top of that. The flat number, the exact pin and everything new stay private. */
const LOGGED_IN = [...OPEN_TO_ALL, 'landlordId', 'address', 'street', 'zipCode', 'rulesPreferences', 'media'] as const;

const pick = (home: object, keys: readonly string[]) => Object.fromEntries(keys.filter((key) => key in home).map((key) => [key, (home as Record<string, unknown>)[key]]));

/** A home as other people who are logged in see it, with its landlord reduced to the public view. */
export function toPublicProperty<T extends { landlord?: any; latitude?: any; longitude?: any }>(property: T): T {
  if (!property) return property;
  return {
    ...pick(property, LOGGED_IN),
    latitude: roughly(property.latitude),
    longitude: roughly(property.longitude),
    ...(property.landlord !== undefined && { landlord: toPublicLandlord(property.landlord) }),
  } as T;
}

/** Staff's own notes on a home. Its landlord and agent don't get them. */
const STAFF_ONLY = ['zoneId', 'verifiedBy', 'visitNudges', 'landlordNudges', 'ownFeePct', 'ownFeeWhy', 'ownFeeById', 'ownFeeAt', 'papers', 'checkedPin', 'newPhotos'];
/** What a landlord told TuCasa when they asked us to list a home. Not for their agent. */
const LANDLORD_ONLY = ['listForMe', 'yesTextedAt', 'yesHow'];

const without = <T extends object>(home: T, keys: string[]) => Object.fromEntries(Object.entries(home).filter(([key]) => !keys.includes(key))) as T;

/** A home as the people who run it see it. Its landlord's account and bank details are only for that landlord. */
export function toRunnersHome<T extends { landlord?: any }>(home: T, user: { id: string; role?: string | null }): T {
  if (user.role === Role.ADMIN) return home;
  const theirs = home.landlord ? home.landlord.userId === user.id : user.role === Role.LANDLORD;
  if (theirs) return without(home, STAFF_ONLY);
  return { ...without(home, [...STAFF_ONLY, ...LANDLORD_ONLY]), ...(home.landlord !== undefined && { landlord: toPublicLandlord(home.landlord) }) };
}

/** A saved home that isn't on the site any more: enough to recognise it by. */
export const toClosedHome = (home: Property) => pick(home, ['id', 'status', 'title', 'listingType', 'lga', 'state', 'price', 'currency', 'period']);

/** A home for people who opened a shared link without logging in: no address, no exact pin, no account ids or files. */
export function toOpenProperty(property: Property) {
  const { landlord, media, rulesPreferences: rules } = property;
  const photos = media?.imageUrls ?? [];
  return {
    ...Object.fromEntries(OPEN_TO_ALL.map((key) => [key, property[key] ?? null])),
    latitude: roughly(property.latitude),
    longitude: roughly(property.longitude),
    rulesPreferences: rules ? { ...rules, guarantorFormUrl: null, rulesFileUrl: null, rulesFileName: null } : null,
    // Someone lives in a rented home, so its rooms and tour are no longer for everyone.
    media: !media
      ? null
      : property.status === PropertyStatus.RENTED
        ? { imageUrls: photos.slice(0, 1) }
        : { imageUrls: photos, videoUrl: media.videoUrl, youtubeUrl: media.youtubeUrl, photos360: media.photos360, floorPlanUrl: media.floorPlanUrl },
    landlord: landlord && {
      id: landlord.id,
      type: landlord.type,
      businessName: landlord.type === 'agency' ? (landlord.businessName ?? null) : null,
      verifiedAt: landlord.verifiedAt ?? null,
      about: landlord.user?.bio ?? null,
      languages: landlord.user?.languages ?? null,
      user: landlord.user && { firstName: landlord.user.firstName ?? null, name: landlord.user.name ?? null, image: landlord.user.image ?? null },
    },
  };
}

/** The Marketplace item a chat is about. The buyer and meet-up stay with the seller. */
export function toChatItem(item?: MarketItem | null) {
  if (!item) return null;
  return { id: item.id, title: item.title, price: item.price, photo: item.photos[0] ?? null, status: item.status, sellerId: item.sellerId };
}
