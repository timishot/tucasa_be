import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ItemStatus, MarketItem } from '@entities/marketplace/market-item.entity';
import { MarketplaceService } from './marketplace.service';

const KEMI = 'u-kemi';
const TOBI = 'u-tobi';
const OURS = 'https://files.test/bucket/';
const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString();

/** Kemi's sofa, which Tobi has messaged about. */
function make(item: Partial<MarketItem> = {}) {
  const sofa = { id: 'i-1', sellerId: KEMI, title: 'Blue sofa', price: 150_000, photos: [OURS + 'a'], status: ItemStatus.SELLING, buyerId: null, ...item } as MarketItem;
  const items = {
    findOne: jest.fn(async ({ where }) => (where.sellerId && where.sellerId !== sofa.sellerId ? null : { ...sofa })),
    update: jest.fn(async (where, changes) => {
      if (where.status !== sofa.status) return { affected: 0 };
      Object.assign(sofa, changes);
      return { affected: 1 };
    }),
    count: jest.fn(async () => 0),
    create: jest.fn((x) => x),
    save: jest.fn(async (x) => ({ id: 'i-2', ...x })),
  };
  const conversations = { findOne: jest.fn(async ({ where }) => (where.participantOneId === TOBI ? { id: 'c-1' } : null)) };
  const chats = { createOrGet: jest.fn(async () => ({ id: 'c-1' })), updateLastMessage: jest.fn() };
  const messages = { createMessage: jest.fn() };
  const config = { get: (k: string) => (k === 'MINIO_ENDPOINT' ? 'https://files.test' : 'bucket') };
  const users = { exists: jest.fn(async ({ where }) => where.id === KEMI && where.phoneNumberVerified) };
  const svc = new MarketplaceService(items as any, {} as any, users as any, conversations as any, chats as any, messages as any, config as any);
  return { svc, sofa, items, messages, chats };
}
const deal = (buyerId = TOBI) => ({ buyerId, agreedPrice: 140_000, meetAt: tomorrow(), meetPlace: 'Jibowu BRT stop' });

describe('MarketplaceService', () => {
  it('reserves for someone who messaged, tells them, then sells', async () => {
    const { svc, sofa, messages } = make();
    await svc.reserve(KEMI, 'i-1', deal());
    expect(sofa).toMatchObject({ status: ItemStatus.RESERVED, buyerId: TOBI, agreedPrice: 140_000 });
    expect(messages.createMessage.mock.calls[0][0].content).toContain('reserved for you at ₦140,000');
    await svc.markSold(KEMI, 'i-1');
    expect(sofa.status).toBe(ItemStatus.SOLD);
  });

  it("won't reserve for someone who never messaged, or for a time that has passed", async () => {
    const { svc } = make();
    await expect(svc.reserve(KEMI, 'i-1', deal('u-stranger'))).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.reserve(KEMI, 'i-1', { ...deal(), meetAt: '2020-01-01T10:00:00Z' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it("only lets the seller touch their item", async () => {
    const { svc } = make();
    for (const attempt of [svc.remove(TOBI, 'i-1'), svc.update(TOBI, 'i-1', { price: 1000 }), svc.markSold(TOBI, 'i-1')]) {
      await expect(attempt).rejects.toBeInstanceOf(NotFoundException);
    }
  });

  it("can't mark as sold, or put back on sale, an item nobody has reserved", async () => {
    const { svc } = make();
    await expect(svc.markSold(KEMI, 'i-1')).rejects.toBeInstanceOf(ConflictException);
    await expect(svc.release(KEMI, 'i-1')).rejects.toBeInstanceOf(ConflictException);
  });

  it('tells the buyer when a reserved item is deleted, and keeps sold items', async () => {
    const reserved = make({ status: ItemStatus.RESERVED, buyerId: TOBI });
    await reserved.svc.remove(KEMI, 'i-1');
    expect(reserved.sofa.status).toBe(ItemStatus.REMOVED);
    expect(reserved.messages.createMessage).toHaveBeenCalledTimes(1);
    const sold = make({ status: ItemStatus.SOLD, buyerId: TOBI });
    await expect(sold.svc.remove(KEMI, 'i-1')).rejects.toBeInstanceOf(ConflictException);
  });

  it('only takes photos uploaded to TuCasa', async () => {
    const { svc } = make();
    await expect(svc.create(KEMI, { photos: ['https://elsewhere.test/a.jpg'] } as any)).rejects.toBeInstanceOf(BadRequestException);
    await expect(svc.create(KEMI, { photos: [OURS + 'b'], price: 500 } as any)).resolves.toMatchObject({ price: 500 });
  });

  it('takes no more items than the limit, and no padded photo addresses', async () => {
    const { svc, items } = make();
    await expect(svc.create(KEMI, { photos: [OURS + 'a' + '?'.repeat(500)] } as any)).rejects.toBeInstanceOf(BadRequestException);
    items.count.mockResolvedValue(100);
    await expect(svc.create(KEMI, { photos: [OURS + 'a'] } as any)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('only lets people with a checked phone sell', async () => {
    const { svc } = make();
    await expect(svc.create(TOBI, { photos: [OURS + 'b'], price: 500 } as any)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it("won't open a chat with yourself", async () => {
    const { svc } = make();
    await expect(svc.message(KEMI, 'i-1')).rejects.toBeInstanceOf(BadRequestException);
  });
});
