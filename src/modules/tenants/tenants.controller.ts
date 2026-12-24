import { BadRequestException, Body, Controller, Delete, Get, Logger, NotFoundException, Param, ParseUUIDPipe, Patch, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { randomUUID } from 'crypto';
import { InjectRepository } from '@nestjs/typeorm';
import { In, MoreThan, Repository } from 'typeorm';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users } from '@database/entities';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { Property } from '@entities/property/property.entity';
import { Landlord } from '@entities/landlord/landlord.entity';
import { Payment, PaymentStatus } from '@entities/payments';
import { addDays, stayOf, todayInLagos } from '@/modules/booking/tenancy';
import { idFileType, MAX_ID_FILE_BYTES, type UploadedDocument } from '@/common/utils/file-type';
import { personName } from '@/common/utils/format';
import { siteUrl } from '@/common/utils/site';
import { MailService } from '@/modules/mail/mail.service';
import { MinioService } from '@/modules/minio/minio.service';
import { theHome } from '@/modules/notifications/notification-words';
import { LandlordTenant } from './landlord-tenant.entity';

const MAX_FILES = 10;
/** So nobody can use us to email strangers. */
const INVITES_A_DAY = 20;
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

/** Each paid year is a booking of its own; this puts the years of one stay together, first to last. */
function wholeStays(bookings: Booking[]): Booking[][] {
  const next = new Map(bookings.filter((b) => b.renewedFromId).map((b) => [b.renewedFromId, b]));
  const ids = new Set(bookings.map((b) => b.id));
  return bookings
    .filter((b) => !b.renewedFromId || !ids.has(b.renewedFromId))
    .map((first) => {
      const years = [first];
      for (let b = next.get(first.id); b; b = next.get(b.id)) years.push(b);
      return years;
    });
}

/** Everyone living in, or who lived in, the signed-in landlord's homes. */
@Controller('landlords/me/tenants')
export class TenantsController {
  private readonly logger = new Logger(TenantsController.name);

  constructor(
    @InjectRepository(LandlordTenant) private tenants: Repository<LandlordTenant>,
    @InjectRepository(Landlord) private landlords: Repository<Landlord>,
    @InjectRepository(Property) private properties: Repository<Property>,
    @InjectRepository(Booking) private bookings: Repository<Booking>,
    @InjectRepository(Payment) private payments: Repository<Payment>,
    @InjectRepository(Users) private users: Repository<Users>,
    private readonly mail: MailService,
    private readonly store: MinioService,
  ) {}

  private async mine(user: Users, id: string) {
    const t = await this.tenants.findOne({ where: { id, landlordUserId: user.id } });
    if (!t) throw new NotFoundException('That tenant is gone.');
    return t;
  }

  /** People with these email addresses who have joined TuCasa and proved the address is theirs. */
  private async joined(emails: (string | null)[]): Promise<Map<string, string>> {
    const wanted = [...new Set(emails.filter((e): e is string => !!e).map((e) => e.toLowerCase()))];
    if (!wanted.length) return new Map();
    const found = await this.users.find({ where: { email: In(wanted), emailVerified: true }, select: { id: true, email: true } });
    return new Map(found.map((u) => [u.email.toLowerCase(), u.id]));
  }

  /** Asks them to join, so they and the landlord can message. Never stops the landlord adding them. */
  private async invite(landlord: Users, tenant: LandlordTenant, home: Property) {
    const today = await this.tenants.countBy({ landlordUserId: landlord.id, invitedAt: MoreThan(new Date(Date.now() - 864e5)) });
    if (!tenant.email || today >= INVITES_A_DAY) return;
    const has = (await this.joined([tenant.email])).size > 0;
    const who = personName(landlord) || 'Your landlord';
    await this.tenants.update(tenant.id, { invitedAt: new Date() });
    await this.mail.sendAgentNotice(
      tenant.email,
      `${who} added you as a tenant on TuCasa`,
      [
        `${who} says you live in ${theHome(home)}.`,
        has ? 'You can message each other about the home on TuCasa.' : 'Join TuCasa with this email address and you can message each other about the home.',
        "If you don't know them, you can ignore this email.",
      ],
      { url: `${siteUrl()}${has ? '/tenant/messages' : '/sign-up'}`, label: has ? 'Open your messages' : 'Join TuCasa' },
      undefined,
      true,
    );
  }

  private async homes(userId: string) {
    const landlord = await this.landlords.findOne({ where: { userId } });
    if (!landlord) return [];
    return this.properties.find({
      where: { landlordId: landlord.id },
      select: ['id', 'title', 'listingType', 'lga', 'address', 'price', 'period'],
    });
  }

  @Get()
  @Roles([ROLE.LANDLORD])
  async list(@CurrentUser() user: Users) {
    const homes = await this.homes(user.id);
    const byId = new Map(homes.map((h) => [h.id, h]));
    const home = (id: string) => {
      const h = byId.get(id);
      return h ? { id: h.id, title: h.title, listingType: h.listingType, lga: h.lga, address: h.address } : null;
    };
    if (!homes.length) return [];

    const booked = await this.bookings.find({
      where: { propertyId: In([...byId.keys()]), status: In([BookingStatus.COMPLETED, BookingStatus.EXPIRED]) },
      relations: ['user'],
    });
    const paid = booked.length
      ? await this.payments.find({ where: { bookingId: In(booked.map((b) => b.id)), status: PaymentStatus.SUCCESS }, select: ['bookingId'] })
      : [];
    const paidIds = new Set(paid.map((p) => p.bookingId));
    const today = todayInLagos();

    const fromBookings = wholeStays(booked.filter((b) => paidIds.has(b.id))).map((years) => {
      const stayFor = (b: Booking) => stayOf({ moveInDate: b.moveInDate, property: byId.get(b.propertyId) });
      const last = years[years.length - 1];
      const now = years.find((b) => stayFor(b).to >= today) ?? last;
      const { from } = stayFor(years[0]);
      const { to } = stayFor(last);
      const past = to < today;
      return {
        id: `booking:${now.id}`,
        bookingId: now.id,
        source: 'tucasa' as const,
        name: [now.user?.firstName, now.user?.lastName].filter(Boolean).join(' ') || 'Tenant',
        phone: now.user?.phoneNumber ?? null,
        email: now.user?.email ?? null,
        userId: now.userId,
        home: home(now.propertyId),
        unit: null,
        rentAYear: now.agreedRent ?? (Number(byId.get(now.propertyId)?.price) || 0),
        movedInOn: from,
        movedOutOn: past ? to : null,
        status: past ? 'past' : from > today ? 'moving_in' : 'current',
        nextRentDue: past ? null : addDays(to, 1),
      };
    });

    const added = await this.tenants.find({ where: { landlordUserId: user.id, propertyId: In([...byId.keys()]) } });
    const joined = await this.joined(added.map((t) => t.email));
    const fromLandlord = added.map((t) => ({
      id: t.id,
      bookingId: null,
      source: 'landlord' as const,
      name: t.name,
      phone: t.phone,
      email: t.email,
      /** Once they join with this email, the landlord can message them. */
      userId: joined.get(t.email?.toLowerCase() ?? '') ?? null,
      invitedAt: t.invitedAt,
      files: t.files.map(({ key: _, ...f }) => f),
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
    const home = homes.find((h) => h.id === body?.propertyId);
    if (!home) throw new BadRequestException('Pick one of your homes.');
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
    const tenant = await this.tenants.save(
      this.tenants.create({
        landlordUserId: user.id,
        propertyId: home.id,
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
    void this.invite(user, tenant, home).catch((err) => this.logger.error(`Invite to tenant ${tenant.id} not sent: ${err.message}`));
    return tenant;
  }

  @Post(':id/files')
  @Roles([ROLE.LANDLORD])
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_ID_FILE_BYTES, files: 1 } }))
  async addFile(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() file?: UploadedDocument) {
    const t = await this.mine(user, id);
    if (!file?.buffer?.length) throw new BadRequestException('Choose a file.');
    const kind = idFileType(file.buffer);
    if (!kind) throw new BadRequestException('Use a PDF, JPG or PNG.');
    if (t.files.length >= MAX_FILES) throw new BadRequestException(`You can keep ${MAX_FILES} files for each tenant. Remove one first.`);
    const kept = {
      id: randomUUID(),
      key: `landlord-tenants/${t.id}/${randomUUID()}.${kind.ext}`,
      // Browsers send the name as bytes; multer reads them as latin1.
      name: Buffer.from(file.originalname, 'latin1').toString('utf8').slice(0, 120),
      type: kind.type,
      bytes: file.size,
      at: new Date().toISOString(),
    };
    await this.store.putPrivate(kept.key, file.buffer, kind.type);
    // Added in one step, so two uploads at once both stay.
    await this.tenants
      .createQueryBuilder()
      .update()
      .set({ files: () => `"files" || :added::jsonb` })
      .where('id = :id', { id: t.id })
      .setParameter('added', JSON.stringify([kept]))
      .execute();
    const { key: _, ...shown } = kept;
    return shown;
  }

  /** A link that opens the file for five minutes. */
  @Get(':id/files/:fileId')
  @Roles([ROLE.LANDLORD])
  async openFile(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Param('fileId', ParseUUIDPipe) fileId: string) {
    const file = (await this.mine(user, id)).files.find((f) => f.id === fileId);
    if (!file) throw new NotFoundException('That file is gone.');
    return { url: await this.store.privateLink(file.key, file.type), type: file.type };
  }

  @Delete(':id/files/:fileId')
  @Roles([ROLE.LANDLORD])
  async removeFile(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Param('fileId', ParseUUIDPipe) fileId: string) {
    const t = await this.mine(user, id);
    const file = t.files.find((f) => f.id === fileId);
    if (!file) return { removed: true };
    await this.tenants.update(t.id, { files: t.files.filter((f) => f.id !== fileId) });
    await this.store.removePrivate([file.key]);
    return { removed: true };
  }

  /** Only tenants the landlord added; TuCasa bookings end through the booking. */
  @Patch(':id/moved-out')
  @Roles([ROLE.LANDLORD])
  async movedOut(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() body: any) {
    const t = await this.mine(user, id);
    const on = str(body?.on, 10) ?? isoDay(new Date());
    if (!DAY.test(on) || on < t.movedInOn) throw new BadRequestException('Pick a day after they moved in.');
    t.movedOutOn = on;
    return this.tenants.save(t);
  }
}
