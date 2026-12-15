import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users } from '@database/entities';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { Property } from '@entities/property/property.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { Payment, PaymentStatus } from '@entities/payments';
import { LandlordTenant } from './landlord-tenant.entity';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const str = (v: any, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const isoDay = (d: Date) => d.toISOString().slice(0, 10);

/** The yearly rent date on or after today, counted from the move-in day. */
function nextDue(movedIn: string, until?: string | null): string | null {
  const d = new Date(movedIn);
  const today = isoDay(new Date());
  while (isoDay(d) < today) d.setFullYear(d.getFullYear() + 1);
  if (until && isoDay(d) > until) return null;
  return isoDay(d);
}

/** Everyone living in, or who lived in, the signed-in landlord's homes. */
@Controller('landlords/me/tenants')
export class TenantsController {
  constructor(
    @InjectRepository(LandlordTenant) private tenants: Repository<LandlordTenant>,
    @InjectRepository(Landlord) private landlords: Repository<Landlord>,
    @InjectRepository(Property) private properties: Repository<Property>,
    @InjectRepository(Booking) private bookings: Repository<Booking>,
    @InjectRepository(Payment) private payments: Repository<Payment>,
  ) {}

  private async homes(userId: string) {
    const landlord = await this.landlords.findOne({ where: { userId } });
    if (!landlord) return [];
    return this.properties.find({
      where: { landlordId: landlord.id },
      select: ['id', 'listingType', 'lga', 'address', 'price'],
    });
  }

  @Get()
  @Roles([ROLE.LANDLORD])
  async list(@CurrentUser() user: Users) {
    const homes = await this.homes(user.id);
    const byId = new Map(homes.map((h) => [h.id, h]));
    const home = (id: string) => {
      const h = byId.get(id);
      return h ? { id: h.id, listingType: h.listingType, lga: h.lga, address: h.address } : null;
    };
    if (!homes.length) return [];

    const booked = await this.bookings.find({
      where: { propertyId: In([...byId.keys()]), status: In([BookingStatus.CONFIRMED, BookingStatus.COMPLETED]) },
      relations: ['user'],
    });
    const paid = booked.length
      ? await this.payments.find({ where: { bookingId: In(booked.map((b) => b.id)), status: PaymentStatus.SUCCESS }, select: ['bookingId'] })
      : [];
    const paidIds = new Set(paid.map((p) => p.bookingId));

    const fromBookings = booked
      .filter((b) => paidIds.has(b.id))
      .map((b) => {
        const movedIn = isoDay(new Date(b.moveInDate));
        const past = b.status === BookingStatus.COMPLETED;
        return {
          id: `booking:${b.id}`,
          bookingId: b.id,
          source: 'tucasa' as const,
          name: [b.user?.firstName, b.user?.lastName].filter(Boolean).join(' ') || 'Tenant',
          phone: b.user?.phoneNumber ?? null,
          email: b.user?.email ?? null,
          userId: b.userId,
          home: home(b.propertyId),
          unit: null,
          rentAYear: Number(byId.get(b.propertyId)?.price) || 0,
          movedInOn: movedIn,
          movedOutOn: past && b.completedAt ? isoDay(new Date(b.completedAt)) : null,
          status: past ? 'past' : movedIn > isoDay(new Date()) ? 'moving_in' : 'current',
          nextRentDue: past ? null : nextDue(movedIn),
        };
      });

    const added = await this.tenants.find({ where: { landlordUserId: user.id, propertyId: In([...byId.keys()]) } });
    const fromLandlord = added.map((t) => ({
      id: t.id,
      bookingId: null,
      source: 'landlord' as const,
      name: t.name,
      phone: t.phone,
      email: t.email,
      userId: null,
      home: home(t.propertyId),
      unit: t.unit,
      rentAYear: t.rentAYear,
      movedInOn: t.movedInOn,
      movedOutOn: t.movedOutOn,
      leaseEndsOn: t.leaseEndsOn,
      emergencyName: t.emergencyName,
      emergencyPhone: t.emergencyPhone,
      notes: t.notes,
      status: t.movedOutOn ? 'past' : t.movedInOn > isoDay(new Date()) ? 'moving_in' : 'current',
      nextRentDue: t.movedOutOn ? null : nextDue(t.movedInOn, t.leaseEndsOn),
    }));

    return [...fromBookings, ...fromLandlord].sort((a, b) => b.movedInOn.localeCompare(a.movedInOn));
  }

  @Post()
  @Roles([ROLE.LANDLORD])
  async add(@CurrentUser() user: Users, @Body() body: any) {
    const homes = await this.homes(user.id);
    if (!homes.some((h) => h.id === body?.propertyId)) throw new BadRequestException('Pick one of your homes.');
    const name = str(body.name, 100);
    const phone = str(body.phone, 30);
    const rent = Math.round(Number(body.rentAYear));
    const movedInOn = str(body.movedInOn, 10);
    const leaseEndsOn = str(body.leaseEndsOn, 10);
    if (!name) throw new BadRequestException('Add their full name.');
    if (!phone || !/^\+?[\d\s-]{7,}$/.test(phone)) throw new BadRequestException('Add a phone number we can use.');
    const email = str(body.email, 200);
    if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new BadRequestException('That email doesn\'t look right.');
    if (!Number.isFinite(rent) || rent <= 0) throw new BadRequestException('Add the rent they pay a year.');
    if (!movedInOn || !DAY.test(movedInOn)) throw new BadRequestException('Add the day they moved in.');
    if (leaseEndsOn && (!DAY.test(leaseEndsOn) || leaseEndsOn <= movedInOn)) throw new BadRequestException('The lease has to end after they moved in.');
    return this.tenants.save(
      this.tenants.create({
        landlordUserId: user.id,
        propertyId: body.propertyId,
        name,
        phone,
        email,
        unit: str(body.unit, 60),
        rentAYear: rent,
        movedInOn,
        leaseEndsOn,
        emergencyName: str(body.emergencyName, 100),
        emergencyPhone: str(body.emergencyPhone, 30),
        notes: str(body.notes, 500),
      }),
    );
  }

  /** Only tenants the landlord added; TuCasa bookings end through the booking. */
  @Patch(':id/moved-out')
  @Roles([ROLE.LANDLORD])
  async movedOut(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() body: any) {
    const t = await this.tenants.findOne({ where: { id, landlordUserId: user.id } });
    if (!t) throw new NotFoundException('That tenant is gone.');
    const on = str(body?.on, 10) ?? isoDay(new Date());
    if (!DAY.test(on) || on < t.movedInOn) throw new BadRequestException('Pick a day after they moved in.');
    t.movedOutOn = on;
    return this.tenants.save(t);
  }
}
