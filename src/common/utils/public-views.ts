import type { MarketItem } from '@entities/marketplace/market-item.entity';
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

/** Between TuCasa and the landlord: nobody else sees these. */
const PRIVATE_TO_HOME = ['flat', 'zoneId', 'sentAt', 'changesAsked', 'changesAskedAt', 'changesNeedVisit', 'turnedDownFor', 'visitNudges', 'removedAt', 'agentChecks', 'listedById', 'forLandlordSince', 'landlordApprovedAt', 'sentBackAt', 'sentBackAbout', 'sentBackNote', 'landlordNudges', 'forIdCheckSince', 'newPin', 'agentChange', 'verifiedBy', 'takenFromId', 'takenAt', 'listForMe', 'filledById', 'filledAt', 'forYesSince', 'yesTextedAt', 'yesHow', 'papers', 'living'];

/** A property with its landlord reduced to the public view. */
export function toPublicProperty<T extends { landlord?: any; latitude?: any; longitude?: any }>(property: T): T {
  if (!property) return property;
  const located = { ...property, latitude: roughly(property.latitude), longitude: roughly(property.longitude) };
  for (const key of PRIVATE_TO_HOME) delete (located as Record<string, unknown>)[key];
  if (property.landlord === undefined) return located;
  return { ...located, landlord: toPublicLandlord(property.landlord) };
}

/** What someone who isn't logged in may see of a home. Anything not listed here stays private, new columns too. */
const OPEN_TO_ALL = ['id', 'status', 'title', 'lga', 'state', 'country', 'listingType', 'propertyType', 'price', 'currency', 'period', 'verifiedAt', 'publishedAt', 'createdAt', 'updatedAt', 'nearby', 'spaceOverview', 'area', 'amenities', 'rentalConditions'] as const;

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
