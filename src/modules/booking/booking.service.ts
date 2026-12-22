//
// import {
//   Injectable,
//   Logger,
//   NotFoundException,
//   BadRequestException,
//   ForbiddenException,
//   ConflictException,
// } from '@nestjs/common';
// import { InjectRepository } from '@nestjs/typeorm';
// import { Repository, In, LessThanOrEqual } from 'typeorm';
// import { Booking, BookingStatus } from '@entities/booking/booking.entity';
// import { Property } from '@entities/property/property.entity';
// import { Users } from '@database/entities';
// import {
//   CreateBookingDto,
//   UpdateBookingStatusDto,
// } from '@/common/dto/booking.dto';
// import { PagedResponseDto } from '@/common/dto/paged.response.dto';
//
// @Injectable()
// export class BookingsService {
//   private readonly logger = new Logger(BookingsService.name);
//
//   constructor(
//     @InjectRepository(Booking)
//     private readonly bookingRepo: Repository<Booking>,
//     @InjectRepository(Property)
//     private readonly propertyRepo: Repository<Property>,
//     @InjectRepository(Users)
//     private readonly userRepo: Repository<Users>,
//   ) {}
//
//   private generateBookingReference(): string {
//     const prefix = 'TUC';
//     const timestamp = Date.now().toString(36).toUpperCase();
//     const random = Math.random().toString(36).substring(2, 8).toUpperCase();
//     return `${prefix}-${timestamp}-${random}`;
//   }
//
//   async hasActiveBooking(userId: string, propertyId: string): Promise<boolean> {
//     const existingBooking = await this.bookingRepo.findOne({
//       where: {
//         userId,
//         propertyId,
//         status: In([
//           BookingStatus.PENDING,
//           BookingStatus.CONFIRMED,
//           BookingStatus.COMPLETED,
//         ]),
//       },
//     });
//
//     return !!existingBooking;
//   }
//
//   async getUserActiveBooking(
//     userId: string,
//     propertyId: string,
//   ): Promise<Booking | null> {
//     return this.bookingRepo.findOne({
//       where: {
//         userId,
//         propertyId,
//         status: In([
//           BookingStatus.PENDING,
//           BookingStatus.CONFIRMED,
//           BookingStatus.COMPLETED,
//         ]),
//       },
//       relations: ['property', 'property.media', 'payments'],
//       order: {
//         payments: { createdAt: 'DESC' } as any,
//       },
//     });
//   }
//
//   async create(userId: string, dto: CreateBookingDto): Promise<Booking> {
//     const user = await this.userRepo.findOne({ where: { id: userId } });
//     if (!user) {
//       throw new NotFoundException(`User with ID ${userId} not found`);
//     }
//
//     const property = await this.propertyRepo.findOne({
//       where: { id: dto.propertyId },
//       relations: ['spaceOverview'],
//     });
//     if (!property) {
//       throw new NotFoundException(
//         `Property with ID ${dto.propertyId} not found`,
//       );
//     }
//     if (property.status !== 'published') {
//       throw new BadRequestException('Property is not available for booking');
//     }
//
//     const hasExistingBooking = await this.hasActiveBooking(
//       userId,
//       dto.propertyId,
//     );
//     if (hasExistingBooking) {
//       throw new ConflictException(
//         'You already have an active booking for this property.',
//       );
//     }
//
//     const moveInDate = new Date(dto.moveInDate);
//     const today = new Date();
//     today.setHours(0, 0, 0, 0);
//     if (moveInDate < today) {
//       throw new BadRequestException('Move-in date cannot be in the past');
//     }
//
//     const maxGuests = property.spaceOverview?.suitableFor
//       ? parseInt(property.spaceOverview.suitableFor)
//       : 4;
//     if (dto.numberOfPeople > maxGuests) {
//       throw new BadRequestException(
//         `Maximum ${maxGuests} guests allowed for this property`,
//       );
//     }
//
//     const booking = this.bookingRepo.create({
//       bookingReference: this.generateBookingReference(),
//       userId,
//       propertyId: dto.propertyId,
//       moveInDate: dto.moveInDate,
//       numberOfPeople: dto.numberOfPeople,
//       specialRequests: dto.specialRequests,
//       documents: dto.documents?.map((doc) => ({
//         ...doc,
//         id: crypto.randomUUID(),
//         uploadedAt: new Date(),
//       })),
//       status: BookingStatus.PENDING,
//     });
//
//     return this.bookingRepo.save(booking);
//   }
//
//   async findById(id: string): Promise<Booking> {
//     const booking = await this.bookingRepo.findOne({
//       where: { id },
//       relations: ['user', 'property', 'property.media', 'payments'],
//     });
//     if (!booking) {
//       throw new NotFoundException(`Booking with ID ${id} not found`);
//     }
//     return booking;
//   }
//
//   async findByReference(reference: string): Promise<Booking> {
//     const booking = await this.bookingRepo.findOne({
//       where: { bookingReference: reference },
//       relations: ['user', 'property', 'property.media', 'payments'],
//     });
//     if (!booking) {
//       throw new NotFoundException(
//         `Booking with reference ${reference} not found`,
//       );
//     }
//     return booking;
//   }
//
//   async findUserBookings(
//     userId: string,
//     page: number,
//     limit: number,
//     status?: BookingStatus,
//   ): Promise<PagedResponseDto<Booking>> {
//     if (page < 1) page = 1;
//     if (limit < 1 || limit > 100) limit = 50;
//
//     const where: any = { userId };
//     if (status) where.status = status;
//
//     const [bookings, total] = await this.bookingRepo.findAndCount({
//       where,
//       relations: ['property', 'property.media', 'payments'],
//       skip: (page - 1) * limit,
//       take: limit,
//       order: { createdAt: 'DESC' },
//     });
//
//     return PagedResponseDto.of(bookings, total, page, limit);
//   }
//
//   async findAll(
//     page: number,
//     limit: number,
//     status?: BookingStatus,
//     userId?: string,
//   ): Promise<PagedResponseDto<Booking>> {
//     if (page < 1) page = 1;
//     if (limit < 1 || limit > 100) limit = 50;
//
//     const where: any = {};
//     if (status) where.status = status;
//     if (userId) where.userId = userId;
//
//     const [bookings, total] = await this.bookingRepo.findAndCount({
//       where,
//       relations: ['user', 'property', 'property.media', 'payments'],
//       skip: (page - 1) * limit,
//       take: limit,
//       order: { createdAt: 'DESC' },
//     });
//
//     return PagedResponseDto.of(bookings, total, page, limit);
//   }
//
//   async findPropertyBookings(
//     propertyId: string,
//     page: number,
//     limit: number,
//     status?: BookingStatus,
//   ): Promise<PagedResponseDto<Booking>> {
//     if (page < 1) page = 1;
//     if (limit < 1 || limit > 100) limit = 50;
//
//     const where: any = { propertyId };
//     if (status) where.status = status;
//
//     const [bookings, total] = await this.bookingRepo.findAndCount({
//       where,
//       relations: ['user', 'payments'],
//       skip: (page - 1) * limit,
//       take: limit,
//       order: { createdAt: 'DESC' },
//     });
//
//     return PagedResponseDto.of(bookings, total, page, limit);
//   }
//
//   async updateStatus(
//     id: string,
//     dto: UpdateBookingStatusDto,
//     adminId: string,
//   ): Promise<Booking> {
//     const booking = await this.findById(id);
//
//     if (dto.status === BookingStatus.CONFIRMED) {
//       booking.confirmedAt = new Date();
//       booking.confirmedBy = adminId;
//     }
//
//     if (dto.status === BookingStatus.CANCELLED) {
//       booking.cancelledAt = new Date();
//       booking.cancellationReason = dto.cancellationReason || null;
//     }
//
//     if (dto.status === BookingStatus.COMPLETED) {
//       booking.completedAt = new Date();
//     }
//
//     booking.status = dto.status;
//     return this.bookingRepo.save(booking);
//   }
//
//   async cancelBooking(
//     id: string,
//     userId: string,
//     reason?: string,
//   ): Promise<Booking> {
//     const booking = await this.findById(id);
//
//     if (booking.userId !== userId) {
//       throw new ForbiddenException('You can only cancel your own bookings');
//     }
//
//     if (
//       booking.status !== BookingStatus.PENDING &&
//       booking.status !== BookingStatus.CONFIRMED
//     ) {
//       throw new BadRequestException(
//         `Cannot cancel booking with status: ${booking.status}`,
//       );
//     }
//
//     booking.status = BookingStatus.CANCELLED;
//     booking.cancelledAt = new Date();
//     booking.cancellationReason = reason || null;
//
//     return this.bookingRepo.save(booking);
//   }
//
//   async getPropertyStats(propertyId: string): Promise<{
//     total: number;
//     pending: number;
//     confirmed: number;
//     completed: number;
//     cancelled: number;
//     rejected: number;
//     expired: number;
//   }> {
//     const [total, pending, confirmed, completed, cancelled, rejected, expired] =
//       await Promise.all([
//         this.bookingRepo.count({ where: { propertyId } }),
//         this.bookingRepo.count({
//           where: { propertyId, status: BookingStatus.PENDING },
//         }),
//         this.bookingRepo.count({
//           where: { propertyId, status: BookingStatus.CONFIRMED },
//         }),
//         this.bookingRepo.count({
//           where: { propertyId, status: BookingStatus.COMPLETED },
//         }),
//         this.bookingRepo.count({
//           where: { propertyId, status: BookingStatus.CANCELLED },
//         }),
//         this.bookingRepo.count({
//           where: { propertyId, status: BookingStatus.REJECTED },
//         }),
//         this.bookingRepo.count({
//           where: { propertyId, status: BookingStatus.EXPIRED },
//         }),
//       ]);
//
//     return {
//       total,
//       pending,
//       confirmed,
//       completed,
//       cancelled,
//       rejected,
//       expired,
//     };
//   }
//
//   async delete(id: string): Promise<void> {
//     const booking = await this.findById(id);
//     await this.bookingRepo.remove(booking);
//   }
//
//   async findLandlordPropertiesWithBookings(
//     landlordId: string,
//     page: number,
//     limit: number,
//     hasBookings?: boolean,
//   ): Promise<PagedResponseDto<any>> {
//     if (page < 1) page = 1;
//     if (limit < 1 || limit > 100) limit = 50;
//
//     let queryBuilder = this.propertyRepo
//       .createQueryBuilder('property')
//       .leftJoinAndSelect('property.media', 'media')
//       .where('property.landlordId = :landlordId', { landlordId });
//
//     if (hasBookings === true) {
//       queryBuilder = queryBuilder.andWhere((qb) => {
//         const subQuery = qb
//           .subQuery()
//           .select('1')
//           .from('bookings', 'booking')
//           .where('booking.propertyId = property.id')
//           .getQuery();
//         return `EXISTS ${subQuery}`;
//       });
//     } else if (hasBookings === false) {
//       queryBuilder = queryBuilder.andWhere((qb) => {
//         const subQuery = qb
//           .subQuery()
//           .select('1')
//           .from('bookings', 'booking')
//           .where('booking.propertyId = property.id')
//           .getQuery();
//         return `NOT EXISTS ${subQuery}`;
//       });
//     }
//
//     const [properties, total] = await queryBuilder
//       .skip((page - 1) * limit)
//       .take(limit)
//       .orderBy('property.createdAt', 'DESC')
//       .getManyAndCount();
//
//     const enhancedProperties = await Promise.all(
//       properties.map(async (property) => {
//         const stats = await this.getPropertyStats(property.id);
//
//         const recentBookings = await this.bookingRepo.find({
//           where: { propertyId: property.id },
//           relations: ['user', 'payments'],
//           order: { createdAt: 'DESC' },
//           take: 5,
//         });
//
//         return {
//           ...property,
//           bookingStats: stats,
//           recentBookings: recentBookings.map((booking) => ({
//             id: booking.id,
//             bookingReference: booking.bookingReference,
//             status: booking.status,
//             moveInDate: booking.moveInDate,
//             numberOfPeople: booking.numberOfPeople,
//             createdAt: booking.createdAt,
//             payments: booking.payments,
//             user: booking.user
//               ? {
//                 id: booking.user.id,
//                 firstName: booking.user.firstName,
//                 lastName: booking.user.lastName,
//                 email: booking.user.email,
//                 phoneNumber: booking.user.phoneNumber,
//               }
//               : null,
//           })),
//         };
//       }),
//     );
//
//     return PagedResponseDto.of(enhancedProperties, total, page, limit);
//   }
//
//   // ─────────────────────────────────────────────────────────────
//   // EXPIRY LOGIC
//   // ─────────────────────────────────────────────────────────────
//
//   /**
//    * Find bookings whose lease has expired.
//    *
//    * A booking is expired when:
//    * - status is COMPLETED (paid and active)
//    * - the lease period has elapsed from moveInDate
//    *
//    * Lease length comes from the property.period (in months), defaulting
//    * to 12 months if not set.
//    */
//   async findExpiredBookings(): Promise<Booking[]> {
//     const now = new Date();
//
//     // Load completed bookings with their property (need property.period)
//     const completedBookings = await this.bookingRepo.find({
//       where: { status: BookingStatus.COMPLETED },
//       relations: ['property'],
//     });
//
//     const expired: Booking[] = [];
//
//     for (const booking of completedBookings) {
//       if (!booking.moveInDate) continue;
//
//       const leaseMonths = Number(booking.property?.period) || 12;
//       const moveIn = new Date(booking.moveInDate);
//       const leaseEnd = new Date(moveIn);
//       leaseEnd.setMonth(leaseEnd.getMonth() + leaseMonths);
//
//       if (leaseEnd <= now) {
//         expired.push(booking);
//       }
//     }
//
//     return expired;
//   }
//
//   /**
//    * Mark a single booking as expired.
//    */
//   async markAsExpired(bookingId: string): Promise<Booking> {
//     const booking = await this.findById(bookingId);
//
//     if (booking.status !== BookingStatus.COMPLETED) {
//       throw new BadRequestException(
//         `Cannot expire booking in status ${booking.status}`,
//       );
//     }
//
//     booking.status = BookingStatus.EXPIRED;
//     return this.bookingRepo.save(booking);
//   }
//
//   /**
//    * Bulk-expire all bookings whose lease has ended.
//    * Called by the cron job.
//    *
//    * Returns the number of bookings that were expired.
//    */
//   async expireElapsedBookings(): Promise<number> {
//     this.logger.log('Running booking expiry scan...');
//
//     const expired = await this.findExpiredBookings();
//
//     if (expired.length === 0) {
//       this.logger.log('No expired bookings found');
//       return 0;
//     }
//
//     for (const booking of expired) {
//       booking.status = BookingStatus.EXPIRED;
//     }
//
//     await this.bookingRepo.save(expired);
//
//     this.logger.log(`Expired ${expired.length} booking(s)`);
//     for (const booking of expired) {
//       this.logger.log(
//         `  → ${booking.bookingReference} (moved in ${booking.moveInDate})`,
//       );
//     }
//
//     return expired.length;
//   }
// }

import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In, LessThanOrEqual, Not } from 'typeorm';
import { Booking, BookingStatus } from '@entities/booking/booking.entity';
import { Property, PropertyStatus } from '@entities/property/property.entity';
import { Users } from '@database/entities';
import {
  CreateBookingDto,
  UpdateBookingStatusDto,
} from '@/common/dto/booking.dto';
import { PagedResponseDto } from '@/common/dto/paged.response.dto';
import {
  PAYMENT_WINDOW_DAYS,
  PAYMENT_WINDOW_MS,
  statusChangeProblem,
} from './booking-rules';

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);

  constructor(
    @InjectRepository(Booking)
    private readonly bookingRepo: Repository<Booking>,
    @InjectRepository(Property)
    private readonly propertyRepo: Repository<Property>,
    @InjectRepository(Users)
    private readonly userRepo: Repository<Users>,
  ) {}

  private generateBookingReference(): string {
    const prefix = 'TUC';
    const timestamp = Date.now().toString(36).toUpperCase();
    const random = Math.random().toString(36).substring(2, 8).toUpperCase();
    return `${prefix}-${timestamp}-${random}`;
  }

  async hasActiveBooking(userId: string, propertyId: string): Promise<boolean> {
    const existingBooking = await this.bookingRepo.findOne({
      where: {
        userId,
        propertyId,
        status: In([
          BookingStatus.PENDING,
          BookingStatus.CONFIRMED,
          BookingStatus.COMPLETED,
        ]),
      },
    });

    return !!existingBooking;
  }

  async getUserActiveBooking(
    userId: string,
    propertyId: string,
  ): Promise<Booking | null> {
    return this.bookingRepo.findOne({
      where: {
        userId,
        propertyId,
        status: In([
          BookingStatus.PENDING,
          BookingStatus.CONFIRMED,
          BookingStatus.COMPLETED,
        ]),
      },
      relations: ['property', 'property.media', 'payments'],
      order: {
        payments: { createdAt: 'DESC' } as any,
      },
    });
  }

  async create(userId: string, dto: CreateBookingDto): Promise<Booking> {
    const user = await this.userRepo.findOne({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException(`User with ID ${userId} not found`);
    }

    const property = await this.propertyRepo.findOne({
      where: { id: dto.propertyId },
      relations: ['spaceOverview'],
    });
    if (!property) {
      throw new NotFoundException(
        `Property with ID ${dto.propertyId} not found`,
      );
    }
    if (property.status !== 'published') {
      throw new BadRequestException('Property is not available for booking');
    }

    const hasExistingBooking = await this.hasActiveBooking(
      userId,
      dto.propertyId,
    );
    if (hasExistingBooking) {
      throw new ConflictException(
        'You already have an active booking for this property.',
      );
    }

    const moveInDate = new Date(dto.moveInDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    if (moveInDate < today) {
      throw new BadRequestException('Move-in date cannot be in the past');
    }

    const maxGuests = property.spaceOverview?.suitableFor
      ? parseInt(property.spaceOverview.suitableFor)
      : 4;
    if (dto.numberOfPeople > maxGuests) {
      throw new BadRequestException(
        `Maximum ${maxGuests} guests allowed for this property`,
      );
    }

    const booking = this.bookingRepo.create({
      bookingReference: this.generateBookingReference(),
      userId,
      propertyId: dto.propertyId,
      moveInDate: dto.moveInDate,
      numberOfPeople: dto.numberOfPeople,
      specialRequests: dto.specialRequests,
      documents: dto.documents?.map((doc) => ({
        ...doc,
        id: crypto.randomUUID(),
        uploadedAt: new Date(),
      })),
      status: BookingStatus.PENDING,
    });

    return this.bookingRepo.save(booking);
  }

  async findById(id: string): Promise<Booking> {
    const booking = await this.bookingRepo.findOne({
      where: { id },
      relations: ['user', 'property', 'property.media', 'payments'],
    });
    if (!booking) {
      throw new NotFoundException(`Booking with ID ${id} not found`);
    }
    return booking;
  }

  async findByReference(reference: string): Promise<Booking> {
    const booking = await this.bookingRepo.findOne({
      where: { bookingReference: reference },
      relations: ['user', 'property', 'property.media', 'payments'],
    });
    if (!booking) {
      throw new NotFoundException(
        `Booking with reference ${reference} not found`,
      );
    }
    return booking;
  }

  async findUserBookings(
    userId: string,
    page: number,
    limit: number,
    status?: BookingStatus,
  ): Promise<PagedResponseDto<Booking>> {
    if (page < 1) page = 1;
    if (limit < 1 || limit > 100) limit = 50;

    const where: any = { userId };
    if (status) where.status = status;

    const [bookings, total] = await this.bookingRepo.findAndCount({
      where,
      relations: ['property', 'property.media', 'payments'],
      skip: (page - 1) * limit,
      take: limit,
      order: { createdAt: 'DESC' },
    });

    return PagedResponseDto.of(bookings, total, page, limit);
  }

  async findAll(
    page: number,
    limit: number,
    status?: BookingStatus,
    userId?: string,
  ): Promise<PagedResponseDto<Booking>> {
    if (page < 1) page = 1;
    if (limit < 1 || limit > 100) limit = 50;

    const where: any = {};
    if (status) where.status = status;
    if (userId) where.userId = userId;

    const [bookings, total] = await this.bookingRepo.findAndCount({
      where,
      relations: ['user', 'property', 'property.media', 'payments'],
      skip: (page - 1) * limit,
      take: limit,
      order: { createdAt: 'DESC' },
    });

    return PagedResponseDto.of(bookings, total, page, limit);
  }

  async findPropertyBookings(
    propertyId: string,
    page: number,
    limit: number,
    status?: BookingStatus,
  ): Promise<PagedResponseDto<Booking>> {
    if (page < 1) page = 1;
    if (limit < 1 || limit > 100) limit = 50;

    const where: any = { propertyId };
    if (status) where.status = status;

    const [bookings, total] = await this.bookingRepo.findAndCount({
      where,
      relations: ['user', 'payments'],
      skip: (page - 1) * limit,
      take: limit,
      order: { createdAt: 'DESC' },
    });

    return PagedResponseDto.of(bookings, total, page, limit);
  }

  async updateStatus(
    id: string,
    dto: UpdateBookingStatusDto,
    adminId: string,
  ): Promise<Booking> {
    const booking = await this.findById(id);

    const problem = statusChangeProblem(booking.status, dto.status);
    if (problem) throw new BadRequestException(problem);

    const changes: Partial<Booking> = { status: dto.status };

    if (dto.status === BookingStatus.CONFIRMED) {
      const property = await this.propertyRepo.findOne({
        where: { id: booking.propertyId },
      });
      if (property?.status === PropertyStatus.RENTED) {
        throw new BadRequestException(
          'Property is already rented — cannot confirm new bookings',
        );
      }

      changes.confirmedAt = new Date();
      changes.confirmedBy = adminId;
      changes.paymentWindowExpiresAt = new Date(Date.now() + PAYMENT_WINDOW_MS);
    }

    if (dto.status === BookingStatus.CANCELLED) {
      changes.cancelledAt = new Date();
      changes.cancellationReason = dto.cancellationReason || null;
    }

    return this.applyChange(booking, changes);
  }

  /**
   * Saves a status change only if nothing else changed the request since it
   * was read, so a cancellation can't overwrite a payment landing at the same
   * moment (or the other way round).
   */
  private async applyChange(
    booking: Booking,
    changes: Partial<Booking>,
  ): Promise<Booking> {
    const { affected } = await this.bookingRepo.update(
      { id: booking.id, status: booking.status },
      changes as any,
    );
    if (!affected) {
      throw new ConflictException(
        'This request has just changed. Refresh the page and try again.',
      );
    }
    return Object.assign(booking, changes);
  }

  /**
   * The landlord takes back their agent's yes. Only before the tenant pays;
   * after that, pulling out is a landlord cancellation with a full refund.
   */
  async undoApproval(booking: Booking, userId: string, reason: string, note?: string): Promise<Booking> {
    if (booking.status !== BookingStatus.CONFIRMED) {
      throw new BadRequestException(
        booking.status === BookingStatus.COMPLETED
          ? 'The tenant has paid. Cancelling now refunds them in full.'
          : 'Only approved requests can be undone',
      );
    }
    if (!booking.confirmedBy || booking.confirmedBy === userId) {
      throw new BadRequestException("Only your agent's yes can be undone");
    }
    return this.applyChange(booking, {
      status: BookingStatus.CANCELLED,
      cancelledAt: new Date(),
      // What the tenant sees; the reason and note are for the agent and admin.
      cancellationReason: 'The landlord has decided not to go ahead',
      undoneAt: new Date(),
      undoneBy: userId,
      undoReason: reason,
      undoNote: note?.trim() || null,
      paymentWindowExpiresAt: null,
    });
  }

  async cancelBooking(
    id: string,
    userId: string,
    reason?: string,
  ): Promise<Booking> {
    const booking = await this.findById(id);

    if (booking.userId !== userId) {
      throw new ForbiddenException('You can only cancel your own bookings');
    }

    if (
      booking.status !== BookingStatus.PENDING &&
      booking.status !== BookingStatus.CONFIRMED
    ) {
      throw new BadRequestException(
        `Cannot cancel booking with status: ${booking.status}`,
      );
    }

    return this.applyChange(booking, {
      status: BookingStatus.CANCELLED,
      cancelledAt: new Date(),
      cancellationReason: reason || null,
    });
  }

  async getPropertyStats(propertyId: string): Promise<{
    total: number;
    pending: number;
    confirmed: number;
    completed: number;
    cancelled: number;
    rejected: number;
    expired: number;
  }> {
    const [total, pending, confirmed, completed, cancelled, rejected, expired] =
      await Promise.all([
        this.bookingRepo.count({ where: { propertyId } }),
        this.bookingRepo.count({
          where: { propertyId, status: BookingStatus.PENDING },
        }),
        this.bookingRepo.count({
          where: { propertyId, status: BookingStatus.CONFIRMED },
        }),
        this.bookingRepo.count({
          where: { propertyId, status: BookingStatus.COMPLETED },
        }),
        this.bookingRepo.count({
          where: { propertyId, status: BookingStatus.CANCELLED },
        }),
        this.bookingRepo.count({
          where: { propertyId, status: BookingStatus.REJECTED },
        }),
        this.bookingRepo.count({
          where: { propertyId, status: BookingStatus.EXPIRED },
        }),
      ]);

    return {
      total,
      pending,
      confirmed,
      completed,
      cancelled,
      rejected,
      expired,
    };
  }

  async delete(id: string): Promise<void> {
    const booking = await this.findById(id);
    await this.bookingRepo.remove(booking);
  }

  async findLandlordPropertiesWithBookings(
    landlordId: string,
    page: number,
    limit: number,
    hasBookings?: boolean,
  ): Promise<PagedResponseDto<any>> {
    if (page < 1) page = 1;
    if (limit < 1 || limit > 100) limit = 50;

    let queryBuilder = this.propertyRepo
      .createQueryBuilder('property')
      .leftJoinAndSelect('property.media', 'media')
      .where('property.landlordId = :landlordId', { landlordId });

    if (hasBookings === true) {
      queryBuilder = queryBuilder.andWhere((qb) => {
        const subQuery = qb
          .subQuery()
          .select('1')
          .from('bookings', 'booking')
          .where('booking.propertyId = property.id')
          .getQuery();
        return `EXISTS ${subQuery}`;
      });
    } else if (hasBookings === false) {
      queryBuilder = queryBuilder.andWhere((qb) => {
        const subQuery = qb
          .subQuery()
          .select('1')
          .from('bookings', 'booking')
          .where('booking.propertyId = property.id')
          .getQuery();
        return `NOT EXISTS ${subQuery}`;
      });
    }

    const [properties, total] = await queryBuilder
      .skip((page - 1) * limit)
      .take(limit)
      .orderBy('property.createdAt', 'DESC')
      .getManyAndCount();

    const enhancedProperties = await Promise.all(
      properties.map(async (property) => {
        const stats = await this.getPropertyStats(property.id);

        const recentBookings = await this.bookingRepo.find({
          where: { propertyId: property.id },
          relations: ['user', 'payments'],
          order: { createdAt: 'DESC' },
          take: 5,
        });

        return {
          ...property,
          bookingStats: stats,
          recentBookings: recentBookings.map((booking) => ({
            id: booking.id,
            bookingReference: booking.bookingReference,
            status: booking.status,
            moveInDate: booking.moveInDate,
            numberOfPeople: booking.numberOfPeople,
            createdAt: booking.createdAt,
            payments: booking.payments,
            user: booking.user
              ? {
                  id: booking.user.id,
                  firstName: booking.user.firstName,
                  lastName: booking.user.lastName,
                  email: booking.user.email,
                  phoneNumber: booking.user.phoneNumber,
                }
              : null,
          })),
        };
      }),
    );

    return PagedResponseDto.of(enhancedProperties, total, page, limit);
  }

  // ═════════════════════════════════════════════════════════════
  // EXPIRY LOGIC
  // ═════════════════════════════════════════════════════════════

  /**
   * Cron 1: Expire CONFIRMED bookings whose 7-day payment window passed.
   */
  async expireOverduePaymentWindows(): Promise<number> {
    // One conditional update, so a request paid at this moment is left alone.
    const { affected } = await this.bookingRepo.update(
      {
        status: BookingStatus.CONFIRMED,
        paymentWindowExpiresAt: LessThanOrEqual(new Date()),
      },
      {
        status: BookingStatus.EXPIRED,
        cancellationReason: `Not paid within ${PAYMENT_WINDOW_DAYS} days, so the approval ended. You can ask again if the home is still free.`,
      },
    );
    if (affected) {
      this.logger.log(`Expired ${affected} booking(s) — payment window passed`);
    }
    return affected ?? 0;
  }

  /**
   * Cron 2: Expire COMPLETED bookings whose lease has ended.
   */
  async expireElapsedBookings(): Promise<number> {
    this.logger.log('Running booking lease-expiry scan...');
    const now = new Date();

    const completedBookings = await this.bookingRepo.find({
      where: { status: BookingStatus.COMPLETED },
      relations: ['property'],
    });

    const expired: Booking[] = [];

    for (const booking of completedBookings) {
      if (!booking.moveInDate) continue;

      const leaseMonths = Number(booking.property?.period) || 12;
      const moveIn = new Date(booking.moveInDate);
      const leaseEnd = new Date(moveIn);
      leaseEnd.setMonth(leaseEnd.getMonth() + leaseMonths);

      if (leaseEnd <= now) {
        booking.status = BookingStatus.EXPIRED;
        booking.cancellationReason = `Lease ended after ${leaseMonths} month(s).`;
        expired.push(booking);
      }
    }

    if (expired.length === 0) {
      this.logger.log('No expired leases found');
      return 0;
    }

    await this.bookingRepo.save(expired);
    this.logger.log(`Expired ${expired.length} lease(s)`);

    // Reopen properties with no remaining active bookings
    const propertyIds = [...new Set(expired.map((b) => b.propertyId))];
    for (const propertyId of propertyIds) {
      const activeCount = await this.bookingRepo.count({
        where: {
          propertyId,
          status: In([BookingStatus.COMPLETED, BookingStatus.CONFIRMED]),
        },
      });
      if (activeCount === 0) {
        await this.propertyRepo.update(propertyId, {
          status: PropertyStatus.PUBLISHED,
        });
        this.logger.log(`Property ${propertyId} reopened for booking`);
      }
    }

    return expired.length;
  }
}