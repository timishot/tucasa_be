import { MarketItem } from '@entities/marketplace/market-item.entity';
import { Users } from '@database/entities';

/** "Kemi O.": enough to know who you're talking to, without the full name. */
export const shortName = (u?: Users | null) =>
  [u?.firstName ?? u?.name?.split(' ')[0], u?.lastName ? `${u.lastName[0].toUpperCase()}.` : ''].filter(Boolean).join(' ') || 'Someone';

/** What anyone may see about an item. Who bought it, and where they meet, stays private. */
export function toPublicItem(i: MarketItem) {
  const { id, title, description, category, condition, price, boughtYear, size, canDeliver, deliveryFee, area, city, photos, status, soldAt, createdAt } = i;
  return { id, sellerId: i.sellerId, title, description, category, condition, price, boughtYear, size, canDeliver, deliveryFee, area, city, photos, status, soldAt, createdAt };
}

export function toSellerCard(u: Users, sold: number) {
  return {
    id: u.id,
    firstName: u.firstName ?? null,
    name: shortName(u),
    image: u.image || null,
    since: u.createdAt,
    emailChecked: u.emailVerified,
    phoneChecked: u.phoneNumberVerified,
    sold,
  };
}

/** The seller's own view: the public part plus the buyer and the meet-up. */
export function toSale(i: MarketItem) {
  const { agreedPrice, reservedAt, meetAt, meetPlace } = i;
  return {
    ...toPublicItem(i),
    agreedPrice,
    reservedAt,
    meetAt,
    meetPlace,
    buyer: i.buyer
      ? { id: i.buyer.id, firstName: i.buyer.firstName ?? null, name: shortName(i.buyer), image: i.buyer.image || null, occupation: i.buyer.occupation, phoneChecked: i.buyer.phoneNumberVerified }
      : null,
  };
}
