import { NotFoundException } from '@nestjs/common';
import { WishlistService } from './wishlist.service';

const home = (status: string, banned = false) => ({ id: 'h', status, title: 'Mini flat', flat: 'Flat 9', latitude: 6.51234, listForMe: { showerPhone: '+2341' }, address: '12 Main Street', landlord: { id: 'l', userId: 'u', payoutAccountNumber: '0123456789', user: { id: 'u', banned } } });

const service = (h: object) => {
  const saved = { id: 'w', userId: 'me', propertyId: 'h', property: h };
  let row: object | null = null;
  const wishlists = { findOne: async () => row, create: (x: object) => x, save: async () => (row = saved), findAndCount: async () => [[saved], 1] };
  return new WishlistService(wishlists as never, { findOne: async () => h } as never);
};

describe('saved homes', () => {
  it('come back without their private parts, on saving and in the list', async () => {
    const s = service(home('published'));
    const seen = JSON.stringify([await s.addToWishlist('me', 'h'), await s.getUserWishlist('me')]);
    expect(seen).toContain('12 Main Street');
    for (const hidden of ['Flat 9', '6.51234', '+2341', '0123456789']) expect(seen).not.toContain(hidden);
  });

  it.each([['draft', false], ['inactive', false], ['published', true]])('a %s home (suspended landlord: %s) cannot be saved, and is only named if it was', async (status, banned) => {
    const s = service(home(status, banned));
    await expect(s.addToWishlist('me', 'h')).rejects.toThrow(NotFoundException);
    const seen = JSON.stringify(await s.getUserWishlist('me'));
    expect(seen).toContain('Mini flat');
    expect(seen).not.toContain('12 Main Street');
  });
});
