import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Not, Repository } from 'typeorm';
import { Users } from '@database/entities';
import { Conversation } from '@entities/message/conversation.entity';
import { ItemStatus, MarketItem } from '@entities/marketplace/market-item.entity';
import { SavedItem } from '@entities/marketplace/saved-item.entity';
import { PagedResponseDto } from '@/common/dto/paged.response.dto';
import { ConversationService } from '@/chat/conversation.service';
import { MessageService } from '@/chat/message.service';
import { BrowseItemsDto, CreateItemDto, ReserveItemDto, UpdateItemDto } from './marketplace.dto';
import { shortName, toPublicItem, toSale, toSellerCard } from './market-views';

const PAGE_SIZE = 24;
/** Items one person can have for sale at once. */
const MOST_FOR_SALE = 100;
/** Nothing from someone TuCasa has suspended is on show. */
const SELLER_OK = { seller: { banned: false } };
/** Items people can still find, message about and save. */
const ON_SHOW = [ItemStatus.SELLING, ItemStatus.RESERVED];

const naira = (n: number) => `₦${n.toLocaleString('en-NG')}`;
const LAGOS_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Lagos', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit',
});

@Injectable()
export class MarketplaceService {
  constructor(
    @InjectRepository(MarketItem) private items: Repository<MarketItem>,
    @InjectRepository(SavedItem) private saved: Repository<SavedItem>,
    @InjectRepository(Users) private users: Repository<Users>,
    @InjectRepository(Conversation) private conversations: Repository<Conversation>,
    private chats: ConversationService,
    private messages: MessageService,
    private config: ConfigService,
  ) {}

  // ─── Buying ──────────────────────────────────────────────

  async browse(f: BrowseItemsDto) {
    const page = f.page ?? 1;
    const limit = f.limit ?? PAGE_SIZE;
    const q = this.items.createQueryBuilder('i').innerJoin('i.seller', 'seller', 'seller.banned = false').where('i.status = :selling', { selling: ItemStatus.SELLING });
    if (f.q) q.andWhere('i.title ILIKE :q', { q: `%${f.q.replace(/[\\%_]/g, '\\$&')}%` });
    if (f.category) q.andWhere('i.category = :category', { category: f.category });
    if (f.condition?.length) q.andWhere('i.condition IN (:...condition)', { condition: f.condition });
    if (f.minPrice !== undefined) q.andWhere('i.price >= :min', { min: f.minPrice });
    if (f.maxPrice !== undefined) q.andWhere('i.price <= :max', { max: f.maxPrice });
    if (f.delivery) q.andWhere('i.canDeliver = true');
    if (f.city) q.andWhere('i.city = :city', { city: f.city });
    if (f.sort === 'price_low') q.orderBy('i.price', 'ASC');
    else if (f.sort === 'price_high') q.orderBy('i.price', 'DESC');
    else q.orderBy('i.createdAt', 'DESC');
    // The id settles ties, so no item shows on two pages.
    const [rows, total] = await q.addOrderBy('i.id').skip((page - 1) * limit).take(limit).getManyAndCount();
    return PagedResponseDto.of(rows.map(toPublicItem), total, page, limit);
  }

  async item(id: string) {
    const item = await this.items.findOne({ where: { id, status: Not(ItemStatus.REMOVED), ...SELLER_OK }, relations: ['seller'] });
    if (!item) throw new NotFoundException("That item isn't on Marketplace any more.");
    return { ...toPublicItem(item), seller: toSellerCard(item.seller!, await this.soldBy(item.sellerId)) };
  }

  async seller(id: string) {
    const user = await this.users.findOne({ where: { id, banned: false } });
    const latest = user && (await this.items.findOne({ where: { sellerId: id, status: Not(ItemStatus.REMOVED) }, order: { createdAt: 'DESC' } }));
    // Only people who have sold something here have a public page.
    if (!user || !latest) throw new NotFoundException("We couldn't find that seller.");
    const [selling, sold] = await Promise.all([
      this.items.find({ where: { sellerId: id, status: ItemStatus.SELLING }, order: { createdAt: 'DESC' }, take: MOST_FOR_SALE }),
      this.soldBy(id),
    ]);
    return {
      ...toSellerCard(user, sold),
      area: `${latest.area}, ${latest.city}`,
      items: selling.map(toPublicItem),
    };
  }

  private soldBy(sellerId: string) {
    return this.items.count({ where: { sellerId, status: ItemStatus.SOLD } });
  }

  /** Opens the buyer's chat with the seller about this item, or finds the one they have. */
  async message(userId: string, id: string) {
    const item = await this.items.findOne({ where: { id, status: In(ON_SHOW), ...SELLER_OK } });
    if (!item) throw new NotFoundException("That item isn't for sale any more.");
    if (item.sellerId === userId) throw new BadRequestException('This is your own item.');
    const chat = await this.chats.createOrGet({ participantOneId: userId, participantTwoId: item.sellerId, itemId: id });
    return { conversationId: chat.id };
  }

  async savedItems(userId: string) {
    const rows = await this.saved.find({ where: { userId, item: { status: In(ON_SHOW), ...SELLER_OK } }, relations: ['item'], order: { createdAt: 'DESC' } });
    return rows.map((r) => toPublicItem(r.item!));
  }

  async save(userId: string, itemId: string) {
    if (!(await this.items.exists({ where: { id: itemId, status: In(ON_SHOW), ...SELLER_OK } }))) throw new NotFoundException("That item isn't for sale any more.");
    await this.saved.upsert({ userId, itemId }, ['userId', 'itemId']);
  }

  async unsave(userId: string, itemId: string) {
    await this.saved.delete({ userId, itemId });
  }

  // ─── Selling ─────────────────────────────────────────────

  async create(sellerId: string, dto: CreateItemDto) {
    if (!(await this.users.exists({ where: { id: sellerId, phoneNumberVerified: true } }))) {
      throw new ForbiddenException('Check your phone number before you sell.');
    }
    if ((await this.items.count({ where: { sellerId, status: In(ON_SHOW) } })) >= MOST_FOR_SALE) throw new BadRequestException(`You can have up to ${MOST_FOR_SALE} items for sale. Delete one you no longer sell first.`);
    this.checkPhotos(dto.photos);
    return toSale(await this.items.save(this.items.create({ ...dto, deliveryFee: dto.canDeliver ? dto.deliveryFee : null, sellerId })));
  }

  async update(sellerId: string, id: string, dto: UpdateItemDto) {
    const item = await this.own(sellerId, id);
    if (dto.photos) this.checkPhotos(dto.photos);
    const canDeliver = dto.canDeliver ?? item.canDeliver;
    await this.change(item, [ItemStatus.SELLING], { ...dto, ...(!canDeliver && { deliveryFee: null }) }, "You can change an item while it's for sale and not reserved.");
    return this.sale(sellerId, id);
  }

  /** Everything the seller has listed, with the totals for the top of My sales. */
  async mySales(sellerId: string) {
    const rows = await this.items.find({ where: { sellerId, status: Not(ItemStatus.REMOVED) }, relations: ['buyer'], order: { createdAt: 'DESC' } });
    const sold = rows.filter((i) => i.status === ItemStatus.SOLD);
    return {
      earned: sold.reduce((sum, i) => sum + (i.agreedPrice ?? i.price), 0),
      sold: sold.length,
      selling: rows.filter((i) => i.status === ItemStatus.SELLING).length,
      toHandOver: rows.filter((i) => i.status === ItemStatus.RESERVED).length,
      items: rows.map(toSale),
    };
  }

  async sale(sellerId: string, id: string) {
    const item = await this.own(sellerId, id);
    const chat = item.buyerId ? await this.chatWith(item, item.buyerId) : null;
    return { ...toSale(item), conversationId: chat?.id ?? null };
  }

  /** People who have messaged the seller about this item: the ones it can be reserved for. */
  async interested(sellerId: string, id: string) {
    await this.own(sellerId, id);
    const chats = await this.conversations.find({ where: { itemId: id, participantTwoId: sellerId }, relations: ['participantOne'], order: { lastMessageAt: 'DESC' } });
    return chats.map((c) => ({ id: c.participantOneId, name: shortName(c.participantOne), image: c.participantOne?.image || null, lastMessage: c.lastMessage ?? null }));
  }

  async reserve(sellerId: string, id: string, dto: ReserveItemDto) {
    const item = await this.own(sellerId, id);
    const meetAt = new Date(dto.meetAt);
    if (meetAt.getTime() < Date.now()) throw new BadRequestException('Pick a time to meet that is still to come.');
    const chat = await this.chatWith(item, dto.buyerId);
    if (!chat) throw new BadRequestException('You can reserve an item for someone who has messaged you about it.');
    await this.change(
      item,
      [ItemStatus.SELLING],
      { status: ItemStatus.RESERVED, buyerId: dto.buyerId, agreedPrice: dto.agreedPrice, meetAt, meetPlace: dto.meetPlace, reservedAt: new Date() },
      'This item is already reserved or sold.',
    );
    await this.tell(chat, sellerId, `${item.title} is reserved for you at ${naira(dto.agreedPrice)}. Meet: ${LAGOS_TIME.format(meetAt)}, ${dto.meetPlace}.`);
    return this.sale(sellerId, id);
  }

  /** The buyer pulled out or didn't come, so the item goes back on Marketplace. */
  async release(sellerId: string, id: string) {
    const item = await this.own(sellerId, id);
    await this.change(
      item,
      [ItemStatus.RESERVED],
      { status: ItemStatus.SELLING, buyerId: null, agreedPrice: null, meetAt: null, meetPlace: null, reservedAt: null },
      "This item isn't reserved.",
    );
    await this.tellBuyer(item, `${item.title} is no longer reserved for you.`);
    return this.sale(sellerId, id);
  }

  async markSold(sellerId: string, id: string) {
    const item = await this.own(sellerId, id);
    await this.change(item, [ItemStatus.RESERVED], { status: ItemStatus.SOLD, soldAt: new Date() }, 'Reserve the item for a buyer first.');
    return this.sale(sellerId, id);
  }

  async remove(sellerId: string, id: string) {
    const item = await this.own(sellerId, id);
    await this.change(item, ON_SHOW, { status: ItemStatus.REMOVED }, "A sold item can't be deleted.");
    if (item.status === ItemStatus.RESERVED) await this.tellBuyer(item, `${item.title} is no longer for sale.`);
  }

  // ─── Shared ──────────────────────────────────────────────

  private async own(sellerId: string, id: string) {
    const item = await this.items.findOne({ where: { id, sellerId, status: Not(ItemStatus.REMOVED) }, relations: ['buyer'] });
    if (!item) throw new NotFoundException("We couldn't find that item in your sales.");
    return item;
  }

  /** Saves only if the item is still as we read it, so two actions at once can't both win. */
  private async change(item: MarketItem, from: ItemStatus[], changes: Partial<MarketItem>, problem: string) {
    if (!from.includes(item.status)) throw new ConflictException(problem);
    const { affected } = await this.items.update({ id: item.id, status: item.status }, changes);
    if (!affected) throw new ConflictException('This item has just changed. Refresh the page and try again.');
  }

  private chatWith(item: MarketItem, buyerId: string) {
    return this.conversations.findOne({ where: { itemId: item.id, participantOneId: buyerId, participantTwoId: item.sellerId } });
  }

  private async tellBuyer(item: MarketItem, text: string) {
    const chat = item.buyerId ? await this.chatWith(item, item.buyerId) : null;
    if (chat) await this.tell(chat, item.sellerId, text);
  }

  private async tell(chat: Conversation, senderId: string, text: string) {
    const content = `Automatic message: ${text}`;
    await this.messages.createMessage({ conversationId: chat.id, senderId, content });
    await this.chats.updateLastMessage(chat.id, content, new Date());
  }

  /** Photos must be files uploaded to TuCasa, never links to other sites. */
  private checkPhotos(photos: string[]) {
    const ours = `${this.config.get<string>('MINIO_ENDPOINT')}/${this.config.get<string>('MINIO_BUCKET_NAME')}/`;
    if (photos.some((p) => !p.startsWith(ours) || !/^[\w-]{1,80}(\.\w{1,5})?$/.test(p.slice(ours.length)))) throw new BadRequestException("One of the photos wasn't uploaded properly. Add it again.");
  }
}
