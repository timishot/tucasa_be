import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users } from '@database/entities';
import { Booking } from '@entities/booking/booking.entity';
import { Property } from '@entities/property/property.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { Payment, PaymentStatus } from '@entities/payments';
import { Review } from './review.entity';

const score = (v: any, label: string) => {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 5) throw new BadRequestException(`Rate ${label} from 1 to 5.`);
  return n;
};

@Controller()
export class ReviewsController {
  constructor(
    @InjectRepository(Review) private reviews: Repository<Review>,
    @InjectRepository(Booking) private bookings: Repository<Booking>,
    @InjectRepository(Property) private properties: Repository<Property>,
    @InjectRepository(Landlord) private landlords: Repository<Landlord>,
    @InjectRepository(Payment) private payments: Repository<Payment>,
    @InjectRepository(Users) private users: Repository<Users>,
  ) {}

  /** A tenant reviews a home they paid for, once they've moved in. */
  @Post('reviews')
  @Roles([ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT])
  async create(@CurrentUser() user: Users, @Body() body: any) {
    const booking = await this.bookings.findOne({ where: { id: body?.bookingId } });
    if (!booking || booking.userId !== user.id) throw new NotFoundException('We couldn\'t find that booking.');
    const paid = await this.payments.exist({ where: { bookingId: booking.id, status: PaymentStatus.SUCCESS } });
    if (!paid) throw new ForbiddenException('You can review a home after you\'ve paid for it.');
    if (new Date(booking.moveInDate).getTime() > Date.now()) throw new ForbiddenException('You can review the home once you\'ve moved in.');
    if (await this.reviews.exist({ where: { bookingId: booking.id } })) throw new BadRequestException('You\'ve already reviewed this home.');
    const text = typeof body.body === 'string' ? body.body.trim() : '';
    if (text.length < 10 || text.length > 2000) throw new BadRequestException('Write between 10 and 2,000 characters.');
    const parts = {
      cleanliness: score(body.cleanliness, 'cleanliness'),
      accuracy: score(body.accuracy, 'how accurate the listing was'),
      responsiveness: score(body.responsiveness, 'how quickly they answered'),
      value: score(body.value, 'value for money'),
    };
    const rating = Math.round((parts.cleanliness + parts.accuracy + parts.responsiveness + parts.value) / 4);
    return this.reviews.save(this.reviews.create({ ...parts, rating, body: text, bookingId: booking.id, propertyId: booking.propertyId, tenantUserId: user.id }));
  }

  /** The reviews the signed-in person has written, so we don't ask them twice. */
  @Get('reviews/mine')
  written(@CurrentUser() user: Users) {
    return this.reviews.find({
      where: { tenantUserId: user.id },
      select: ['id', 'bookingId', 'cleanliness', 'accuracy', 'responsiveness', 'value', 'body', 'reply', 'createdAt'],
      order: { createdAt: 'DESC' },
    });
  }

  private async homeIds(userId: string) {
    const landlord = await this.landlords.findOne({ where: { userId } });
    if (!landlord) return new Map<string, Property>();
    const homes = await this.properties.find({ where: { landlordId: landlord.id }, select: ['id', 'listingType', 'lga', 'address'] });
    return new Map(homes.map((h) => [h.id, h]));
  }

  /** Reviews of the signed-in landlord's homes, newest first. */
  @Get('landlords/me/reviews')
  @Roles([ROLE.LANDLORD])
  async mine(@CurrentUser() user: Users) {
    const homes = await this.homeIds(user.id);
    if (!homes.size) return [];
    const rows = await this.reviews.find({ where: { propertyId: In([...homes.keys()]) }, order: { createdAt: 'DESC' } });
    const people = rows.length ? await this.users.find({ where: { id: In([...new Set(rows.map((r) => r.tenantUserId))]) }, select: ['id', 'firstName', 'lastName', 'image'] }) : [];
    const who = new Map(people.map((p) => [p.id, p]));
    return rows.map((r) => {
      const p = who.get(r.tenantUserId);
      const h = homes.get(r.propertyId)!;
      return {
        ...r,
        tenantUserId: undefined,
        tenant: { name: [p?.firstName, p?.lastName?.[0] ? `${p.lastName[0]}.` : ''].filter(Boolean).join(' ') || 'Tenant', image: p?.image ?? null },
        home: { id: h.id, listingType: h.listingType, lga: h.lga, address: h.address },
      };
    });
  }

  /** The landlord answers a review. Shown under it; can be changed. */
  @Patch('landlords/me/reviews/:id/reply')
  @Roles([ROLE.LANDLORD])
  async reply(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() body: any) {
    const r = await this.reviews.findOne({ where: { id } });
    const homes = await this.homeIds(user.id);
    if (!r || !homes.has(r.propertyId)) throw new NotFoundException('That review is gone.');
    const text = typeof body?.reply === 'string' ? body.reply.trim() : '';
    if (!text || text.length > 1000) throw new BadRequestException('Write a reply of up to 1,000 characters.');
    r.reply = text;
    r.repliedAt = new Date();
    return this.reviews.save(r);
  }
}
