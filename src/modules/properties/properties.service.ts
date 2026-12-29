// modules/properties/properties.service.ts
import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { PagedResponseDto } from '@/common/dto/paged.response.dto';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { todayInLagos } from '@/modules/booking/tenancy';
import { Landlord } from '@entities/landlord/landlord.entity';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { Users } from '@database/entities';
import { personName } from '@/common/utils/format';
import { allAnswered } from '@/modules/living/living-rules';
import { LivingService } from '@/modules/living/living.service';
import { ListingFlowService } from './listing-flow.service';
import { TenantNewsService } from '@/modules/notifications/tenant-news.service';
import { takenDownHomes } from '@/modules/viewings/taken-down';
import { FlagStatus } from '@entities/viewing/viewing.entity';
import {
  CreatePropertyDto,
  UpdatePropertyDto,
} from '@/common/dto/property.dto';


@Injectable()
export class PropertiesService {
  constructor(
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
    @InjectRepository(Landlord)
    private readonly landlordRepo: Repository<Landlord>,
    private readonly news: TenantNewsService,
    private readonly flow: ListingFlowService,
    private readonly living: LivingService,
  ) {}

  /**
   * Create a new property
   */
  async create(dto: CreatePropertyDto) {
    // Validate UUID format
    if (!this.isValidUUID(dto.landlordId)) {
      throw new BadRequestException('Invalid landlord ID format');
    }

    const landlord = await this.landlordRepo.findOne({
      where: { id: dto.landlordId },
      relations: ['user'],
    });

    if (!landlord) {
      throw new NotFoundException(
        `Landlord with ID ${dto.landlordId} not found`,
      );
    }

    const property = this.propertyRepo.create({
      ...dto,
      landlord,
      status: PropertyStatus.DRAFT,
    });

    return this.propertyRepo.save(property);
  }

  /**
   * Find property by ID with all relations
   */
  async findById(id: string) {
    // Validate UUID format
    if (!this.isValidUUID(id)) {
      throw new BadRequestException('Invalid property ID format');
    }

    const property = await this.propertyRepo.findOne({
      where: { id },
      relations: [
        'landlord',
        'landlord.user',
        'spaceOverview',
        'area',
        'amenities',
        'rentalConditions',
        'rentalConditions.customFees',
        'rulesPreferences',
        'media',
      ],
    });

    if (!property) {
      throw new NotFoundException(`Property with ID ${id} not found`);
    }

    return property;
  }

  /**
   * Find all properties with filters
   */
  async findAll(
    page: number,
    limit: number,
    filters?: {
      status?: PropertyStatus;
      lga?: string;
      landlordId?: string;
      minPrice?: number;
      maxPrice?: number;
      /** Only homes tenants may see. */
      onSite?: boolean;
    },
  ) {
    if (page < 1) page = 1;
    if (limit < 1 || limit > 100) limit = 50;

    const queryBuilder = this.propertyRepo
      .createQueryBuilder('property')
      .leftJoinAndSelect('property.landlord', 'landlord')
      .leftJoinAndSelect('property.media', 'media')
      .leftJoinAndSelect('property.spaceOverview', 'spaceOverview')
      .leftJoinAndSelect('property.area', 'area')
      .leftJoinAndSelect('property.amenities', 'amenities')
      .leftJoinAndSelect('property.rentalConditions', 'rentalConditions')
      .leftJoinAndSelect('rentalConditions.customFees', 'customFees')
      .leftJoinAndSelect(
        'property.rulesPreferences',
        'rulesPreferences',
      )
      .leftJoinAndSelect('landlord.user', 'user');


    if (filters?.status) {
      queryBuilder.andWhere('property.status = :status', {
        status: filters.status,
      });
    }
    if (filters?.lga) {
      queryBuilder.andWhere('property.lga = :lga', { lga: filters.lga });
    }
    // Homes their landlord deleted are kept only for past bookings.
    queryBuilder.andWhere('property.removedAt IS NULL');
    if (filters?.onSite) queryBuilder.andWhere('user.banned IS NOT TRUE');
    if (filters?.landlordId) {
      if (!this.isValidUUID(filters.landlordId)) {
        throw new BadRequestException('Invalid landlord ID format');
      }
      queryBuilder.andWhere('property.landlordId = :landlordId', {
        landlordId: filters.landlordId,
      });
    }
    if (filters?.minPrice) {
      queryBuilder.andWhere('property.price >= :minPrice', {
        minPrice: filters.minPrice,
      });
    }
    if (filters?.maxPrice) {
      queryBuilder.andWhere('property.price <= :maxPrice', {
        maxPrice: filters.maxPrice,
      });
    }

    const [properties, total] = await queryBuilder
      .skip((page - 1) * limit)
      .take(limit)
      .orderBy('property.createdAt', 'DESC')
      .getManyAndCount();

    return PagedResponseDto.of(properties, total, page, limit);
  }

  /** These homes with everything a home's card or page shows. In no particular order. */
  withDetails(ids: string[]): Promise<Property[]> {
    if (!ids.length) return Promise.resolve([]);
    return this.propertyRepo.find({
      where: { id: In(ids) },
      relations: { landlord: { user: true }, media: true, spaceOverview: true, area: true, amenities: true, rentalConditions: { customFees: true }, rulesPreferences: true },
    });
  }

  /**
   * Find properties by landlord ID
   */
  async findByLandlord(landlordId: string, page: number, limit: number) {
    const found = await this.findAll(page, limit, { landlordId });
    return { ...found, data: await this.withNames(found.data) };
  }

  /** Who from the landlord's side listed each home and who asked to change it, by name, and whether TuCasa took it down. */
  async withNames(homes: Property[]) {
    const ids = [...new Set(homes.flatMap((p) => [p.listedById, p.filledById, p.agentChange?.byId]).filter((x): x is string => !!x))];
    const people = ids.length ? await this.propertyRepo.manager.find(Users, { where: { id: In(ids) }, select: { id: true, name: true, firstName: true, lastName: true } }) : [];
    const names = new Map(people.map((u) => [u.id, personName(u)]));
    const down = await takenDownHomes(this.propertyRepo.manager, homes.map((p) => p.id));
    return homes.map((p) => ({
      ...p,
      takenDown: down.get(p.id) ?? null,
      filledByName: p.filledById ? names.get(p.filledById) ?? null : null,
      listedByName: p.listedById ? names.get(p.listedById) ?? null : null,
      agentChange: p.agentChange && { ...p.agentChange, byName: names.get(p.agentChange.byId) ?? undefined },
    }));
  }

  /**
   * Update property
   */
  async update(id: string, dto: UpdatePropertyDto, byId?: string) {
    const property = await this.findById(id);
    const newPin = byId ? this.flow.pinToCheck(property, dto, byId) : null;
    if (newPin) {
      const { latitude: _lat, longitude: _lng, nearby, ...rest } = dto;
      dto = rest;
      property.newPin = { ...newPin, ...(nearby && { nearby }) };
    }
    // What a tenant agreed to or paid for keeps its length.
    if (dto.period != null && dto.period !== property.period && (await this.propertyRepo.manager.exists(Booking, { where: { propertyId: id, status: In([BookingStatus.CONFIRMED, BookingStatus.COMPLETED]) } })))
      throw new BadRequestException({ code: 'HOME_TAKEN', message: "Someone is renting this home or about to pay for it, so you can't change how long it's let for." });
    const was = Number(property.price);
    const { living, ...rest } = dto;
    // Fields that weren't sent are undefined here. Copying those would blank them in the reply.
    Object.assign(property, Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined)));
    if (living) property.living = { light: living.light ?? null, rain: living.rain ?? null, water: living.water ?? null, at: new Date().toISOString() };
    const saved = await this.propertyRepo.save(property);
    const now = Number(saved.price);
    if (was && now && was !== now) void this.news.priceChanged(id, was, now);
    if (living) void this.living.settle(id);
    return saved;
  }

  /**
   * Send a finished home on: to its landlord, to TuCasa, or back live
   */
  async publish(id: string, by: Pick<Users, 'id' | 'role'>) {
    const property = await this.findById(id);
    if (property.status !== PropertyStatus.RENTED && !this.isPropertyComplete(property)) {
      throw new BadRequestException(
        'Cannot publish property. Please complete all required sections: Space Overview, Area, Amenities, Rental Conditions, Rules, and Media.',
      );
    }
    // Homes that were live before we asked can still go back up.
    if (property.status === PropertyStatus.DRAFT && !allAnswered(property.living)) {
      throw new BadRequestException({ code: 'LIVING_NEEDED', message: "Say what it's like there first: light, heavy rain and water." });
    }
    await this.flow.send(id, by);
    return this.findById(id);
  }

  /**
   * Archive property
   */
  async archive(id: string) {
    const property = await this.findById(id);
    if (property.status === PropertyStatus.RENTED)
      throw new BadRequestException({ code: 'HOME_RENTED', message: 'Someone is renting this home, so it is already hidden from search.' });
    property.status = PropertyStatus.INACTIVE;
    return this.propertyRepo.save(property);
  }

  /** Counts one look at a home per person per day. */
  async seen(propertyId: string, viewerId: string): Promise<void> {
    await this.propertyRepo.query(
      `INSERT INTO "home_views" ("propertyId","viewerId","day") VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
      [propertyId, viewerId, todayInLagos()],
    );
  }

  /** How a home is doing, for its landlord. */
  async figures(propertyId: string): Promise<{ viewsThisMonth: number; savedBy: number; requests: number }> {
    const [row] = await this.propertyRepo.query(
      `SELECT (SELECT count(*)::int FROM "home_views" WHERE "propertyId" = $1 AND "day" >= $2) AS "viewsThisMonth",
              (SELECT count(*)::int FROM "wishlists" WHERE "propertyId" = $1) AS "savedBy",
              (SELECT count(*)::int FROM "bookings" WHERE "propertyId" = $1 AND "status" = 'pending') AS "requests"`,
      [propertyId, `${todayInLagos().slice(0, 7)}-01`],
    );
    return row;
  }

  /**
   * Take a home off the landlord's list for good. The record stays, because
   * past bookings, payments and agreements point at it.
   */
  async delete(id: string) {
    const property = await this.findById(id);
    if ((await takenDownHomes(this.propertyRepo.manager, [id])).get(id) === FlagStatus.UNDER_REVIEW)
      throw new ConflictException({ code: 'HOME_TAKEN_DOWN', message: "TuCasa is still looking into this home. You can delete it once that's decided." });
    const waiting = await this.propertyRepo.manager.count(Booking, {
      where: { propertyId: id, status: In([BookingStatus.PENDING, BookingStatus.CONFIRMED]) },
    });
    if (waiting)
      throw new ConflictException({
        code: 'HOME_HAS_REQUESTS',
        message: 'A tenant has asked to rent this home or is about to pay. Answer them first, or pause the listing instead.',
      });
    await this.propertyRepo.update(property.id, { status: PropertyStatus.INACTIVE, removedAt: new Date() });
    return { message: 'Property deleted successfully' };
  }

  /**
   * Check if property is complete enough to publish
   */
  private isPropertyComplete(property: Property): boolean {
    // Check if all required relations exist
    return !!(
      property.spaceOverview &&
      property.area &&
      property.amenities &&
      property.rentalConditions &&
      property.rulesPreferences &&
      property.media &&
      property.media.imageUrls?.length > 0
    );
  }

  /**
   * Helper method to validate UUID
   */
  private isValidUUID(uuid: string): boolean {
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    return uuidRegex.test(uuid);
  }
}
