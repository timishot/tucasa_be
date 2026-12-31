//
// // modules/bookings/bookings.controller.ts
// import {
//   Body,
//   Controller,
//   Get,
//   Post,
//   Put,
//   Delete,
//   Param,
//   Query,
//   HttpCode,
//   HttpStatus,
//   ForbiddenException,
// } from '@nestjs/common';
// import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
//
// import { CurrentUser } from '@/common/decorators/current-user.decorator';
// import { Users, Role } from '@/database/entities';
// import {
//   CreateBookingDto,
//   UpdateBookingStatusDto,
//   BookingResponseDto,
//   PropertyBriefDto,
//   UserBriefDto,
// } from '@/common/dto/booking.dto';
// import { Roles } from '@thallesp/nestjs-better-auth';
// import { Roles as ROLE } from '@/lib/auth';
// import { PropertiesService } from '@/modules/properties/properties.service';
// import { LandlordsService } from '@/modules/landords/landlords.service';
// import { BookingsService } from '@/modules/booking/booking.service';
// import { BookingStatus } from '@entities/booking/booking.entity';
//
//
// @ApiTags('Bookings')
// @Controller('bookings')
// export class BookingsController {
//   constructor(
//     private readonly bookingsService: BookingsService,
//     private readonly propertiesService: PropertiesService,
//     private readonly landlordsService: LandlordsService,
//   ) {}
//
//   @Post()
//   @Roles([ROLE.USER])
//   @ApiOperation({ summary: 'Create a new booking' })
//   @ApiResponse({
//     status: 201,
//     description: 'Booking created successfully',
//     type: BookingResponseDto,
//   })
//   @ApiResponse({ status: 400, description: 'Invalid booking data' })
//   @ApiResponse({ status: 404, description: 'Property not found' })
//   @ApiResponse({
//     status: 409,
//     description: 'User already has an active booking for this property',
//   })
//   async create(
//     @Body() dto: CreateBookingDto,
//     @CurrentUser() user: Users,
//   ): Promise<BookingResponseDto> {
//     const booking = await this.bookingsService.create(user.id, dto);
//     return this.mapToResponseDto(booking);
//   }
//
//   @Get()
//   @Roles([ROLE.ADMIN])
//   @ApiOperation({ summary: 'Get all bookings (Admin only)' })
//   @ApiResponse({ status: 200, description: 'Bookings retrieved successfully' })
//   async findAll(
//     @Query('page') page: number = 1,
//     @Query('limit') limit: number = 50,
//     @Query('status') status?: string,
//     @Query('userId') userId?: string,
//   ): Promise<any> {
//     const result = await this.bookingsService.findAll(
//       page,
//       limit,
//       status as BookingStatus,
//       userId,
//     );
//
//     return {
//       ...result,
//       data: result.data.map((booking) => this.mapToResponseDto(booking)),
//     };
//   }
//
//   @Get('check/:propertyId')
//   @Roles([ROLE.USER])
//   @ApiOperation({
//     summary: 'Check if user has an active booking for a property',
//   })
//   @ApiResponse({
//     status: 200,
//     description: 'Returns booking status',
//   })
//   async checkUserBooking(
//     @Param('propertyId') propertyId: string,
//     @CurrentUser() user: Users,
//   ): Promise<{ hasActiveBooking: boolean; booking?: BookingResponseDto }> {
//     const hasActiveBooking = await this.bookingsService.hasActiveBooking(
//       user.id,
//       propertyId,
//     );
//
//     if (hasActiveBooking) {
//       const booking = await this.bookingsService.getUserActiveBooking(
//         user.id,
//         propertyId,
//       );
//       return {
//         hasActiveBooking: true,
//         booking: booking ? this.mapToResponseDto(booking) : undefined,
//       };
//     }
//
//     return { hasActiveBooking: false };
//   }
//
//   @Get('my')
//   @Roles([ROLE.USER, ROLE.ADMIN])
//   @ApiOperation({ summary: 'Get my bookings' })
//   @ApiResponse({
//     status: 200,
//     description: 'Bookings retrieved successfully',
//   })
//   async getMyBookings(
//     @CurrentUser() user: Users,
//     @Query('page') page: number = 1,
//     @Query('limit') limit: number = 50,
//     @Query('status') status?: string,
//   ): Promise<any> {
//     const result = await this.bookingsService.findUserBookings(
//       user.id,
//       page,
//       limit,
//       status as any,
//     );
//
//     return {
//       ...result,
//       data: result.data.map((booking) => this.mapToResponseDto(booking)),
//     };
//   }
//
//   @Get('property/:propertyId')
//   @Roles([ROLE.LANDLORD, ROLE.ADMIN])
//   @ApiOperation({ summary: 'Get bookings for a property (Landlord only)' })
//   @ApiResponse({
//     status: 200,
//     description: 'Bookings retrieved successfully',
//   })
//   @ApiResponse({ status: 403, description: 'Access denied' })
//   async getPropertyBookings(
//     @Param('propertyId') propertyId: string,
//     @CurrentUser() user: Users,
//     @Query('page') page: number = 1,
//     @Query('limit') limit: number = 50,
//     @Query('status') status?: string,
//   ): Promise<any> {
//     const property = await this.propertiesService.findById(propertyId);
//     const landlord = await this.landlordsService.findByUserId(user.id);
//
//     if (property.landlordId !== landlord?.id) {
//       throw new ForbiddenException(
//         'You can only view bookings for your own properties',
//       );
//     }
//
//     const result = await this.bookingsService.findPropertyBookings(
//       propertyId,
//       page,
//       limit,
//       status as any,
//     );
//
//     return {
//       ...result,
//       data: result.data.map((booking) => this.mapToResponseDto(booking)),
//     };
//   }
//
//   @Get('property/:propertyId/stats')
//   @Roles([ROLE.LANDLORD, ROLE.ADMIN])
//   @ApiOperation({ summary: 'Get booking statistics for a property' })
//   @ApiResponse({
//     status: 200,
//     description: 'Statistics retrieved successfully',
//   })
//   async getPropertyStats(
//     @Param('propertyId') propertyId: string,
//     @CurrentUser() user: Users,
//   ): Promise<any> {
//     const property = await this.propertiesService.findById(propertyId);
//     const landlord = await this.landlordsService.findByUserId(user.id);
//
//     if (property.landlordId !== landlord?.id) {
//       throw new ForbiddenException('Access denied');
//     }
//
//     return this.bookingsService.getPropertyStats(propertyId);
//   }
//
//   @Get(':id')
//   @Roles([ROLE.USER, ROLE.ADMIN])
//   @ApiOperation({ summary: 'Get booking by ID with full details' })
//   @ApiResponse({
//     status: 200,
//     description: 'Booking retrieved successfully',
//     type: BookingResponseDto,
//   })
//   @ApiResponse({ status: 404, description: 'Booking not found' })
//   async findById(@Param('id') id: string): Promise<BookingResponseDto> {
//     const booking = await this.bookingsService.findById(id);
//     return this.mapToResponseDto(booking);
//   }
//
//   @Get('reference/:reference')
//   @ApiOperation({ summary: 'Get booking by reference with full details' })
//   @ApiResponse({
//     status: 200,
//     description: 'Booking retrieved successfully',
//     type: BookingResponseDto,
//   })
//   @ApiResponse({ status: 404, description: 'Booking not found' })
//   async findByReference(
//     @Param('reference') reference: string,
//   ): Promise<BookingResponseDto> {
//     const booking = await this.bookingsService.findByReference(reference);
//     return this.mapToResponseDto(booking);
//   }
//
//   @Get('landlord/properties')
//   @Roles([ROLE.USER, ROLE.ADMIN])
//   @ApiOperation({
//     summary: 'Get all properties with bookings for the landlord',
//   })
//   @ApiResponse({
//     status: 200,
//     description: 'Properties with bookings retrieved successfully',
//   })
//   @ApiResponse({ status: 403, description: 'Access denied' })
//   async getLandlordPropertiesWithBookings(
//     @CurrentUser() user: Users,
//     @Query('page') page: number = 1,
//     @Query('limit') limit: number = 50,
//     @Query('hasBookings') hasBookings?: boolean,
//   ): Promise<any> {
//     const landlord = await this.landlordsService.findByUserId(user.id);
//
//     if (!landlord) {
//       throw new ForbiddenException('Landlord profile not found');
//     }
//
//     const result =
//       await this.bookingsService.findLandlordPropertiesWithBookings(
//         landlord.id,
//         page,
//         limit,
//         hasBookings,
//       );
//
//     return result;
//   }
//
//   @Put(':id/status')
//   @Roles([ROLE.USER, ROLE.ADMIN])
//   @ApiOperation({ summary: 'Update booking status (Landlord/Admin only)' })
//   @ApiResponse({
//     status: 200,
//     description: 'Booking status updated successfully',
//     type: BookingResponseDto,
//   })
//   async updateStatus(
//     @Param('id') id: string,
//     @Body() dto: UpdateBookingStatusDto,
//     @CurrentUser() user: Users,
//   ): Promise<BookingResponseDto> {
//     const booking = await this.bookingsService.findById(id);
//     const property = await this.propertiesService.findById(booking.propertyId);
//     const landlord = await this.landlordsService.findByUserId(user.id);
//
//     if (user.role !== Role.ADMIN && property.landlordId !== landlord?.id) {
//       throw new ForbiddenException(
//         'You can only update bookings for your own properties',
//       );
//     }
//
//     const updatedBooking = await this.bookingsService.updateStatus(
//       id,
//       dto,
//       user.id,
//     );
//     return this.mapToResponseDto(updatedBooking);
//   }
//
//   @Put(':id/cancel')
//   @Roles([ROLE.USER])
//   @ApiOperation({ summary: 'Cancel a booking' })
//   @ApiResponse({
//     status: 200,
//     description: 'Booking cancelled successfully',
//     type: BookingResponseDto,
//   })
//   async cancelBooking(
//     @Param('id') id: string,
//     @Body('reason') reason: string,
//     @CurrentUser() user: Users,
//   ): Promise<BookingResponseDto> {
//     const booking = await this.bookingsService.cancelBooking(
//       id,
//       user.id,
//       reason,
//     );
//     return this.mapToResponseDto(booking);
//   }
//
//   @Delete(':id')
//   @Roles([ROLE.ADMIN])
//   @HttpCode(HttpStatus.NO_CONTENT)
//   @ApiOperation({ summary: 'Delete booking (Admin only)' })
//   @ApiResponse({ status: 204, description: 'Booking deleted successfully' })
//   async delete(@Param('id') id: string): Promise<void> {
//     await this.bookingsService.delete(id);
//   }
//
//   /**
//    * Map Booking entity to BookingResponseDto with full property and user data
//    */
//   private mapToResponseDto(booking: any): BookingResponseDto {
//     const response: BookingResponseDto = {
//       id: booking.id,
//       bookingReference: booking.bookingReference,
//       userId: booking.userId,
//       propertyId: booking.propertyId,
//       moveInDate: booking.moveInDate,
//       numberOfPeople: booking.numberOfPeople,
//       status: booking.status,
//       specialRequests: booking.specialRequests,
//       documents: booking.documents,
//       confirmedAt: booking.confirmedAt,
//       confirmedBy: booking.confirmedBy,
//       cancelledAt: booking.cancelledAt,
//       cancellationReason: booking.cancellationReason,
//       completedAt: booking.completedAt,
//       createdAt: booking.createdAt,
//
//       updatedAt: booking.updatedAt,
//     };
//
//     // Add property data if loaded
//     if (booking.property) {
//       response.property = {
//         id: booking.property.id,
//         address: booking.property.address,
//         lga: booking.property.lga,
//         state: booking.property.state,
//         country: booking.property.country,
//         price: booking.property.price,
//         currency: booking.property.currency,
//         propertyType: booking.property.propertyType,
//         listingType: booking.property.listingType,
//         status: booking.property.status,
//         media: booking.property.media
//           ? {
//               imageUrls: booking.property.media.imageUrls || [],
//               videoUrl: booking.property.media.videoUrl || null,
//               youtubeUrl: booking.property.media.youtubeUrl || null,
//             }
//           : undefined,
//       };
//     }
//
//     // Add user data if loaded
//     if (booking.user) {
//       response.user = {
//         id: booking.user.id,
//         firstName: booking.user.firstName,
//         lastName: booking.user.lastName,
//         email: booking.user.email,
//         phoneNumber: booking.user.phoneNumber,
//       };
//     }
//
//     return response;
//   }
// }

import {
  Body,
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Param,
  ParseUUIDPipe,
  Query,
  Header,
  HttpCode,
  HttpStatus,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';

import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users, Role } from '@/database/entities';
import {
  CreateBookingDto,
  AskAgainDto,
  AskForDocumentDto,
  SentFileDto,
  UpdateBookingStatusDto,
  BookingResponseDto,
  PropertyBriefDto,
  UserBriefDto,
} from '@/common/dto/booking.dto';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { OwnsProperty } from '@/common/guards/property-owner.guard';
import { PropertiesService } from '@/modules/properties/properties.service';
import { LandlordsService } from '@/modules/landords/landlords.service';
import { BookingsService } from '@/modules/booking/booking.service';
import { RequestDocumentsService } from '@/modules/booking/request-documents.service';
import { AgentNoticesService } from '@/modules/agents/agent-notices.service';
import { AgentsService } from '@/modules/agents/agents.service';
import { BookingStatus } from '@entities/booking/booking.entity';
import { documentFor, RENTED_TO_ANOTHER, seesDocuments } from './booking-rules';
import { UndoApprovalDto } from '@/common/dto/viewing.dto';
import { IdentityCheckService } from '@/modules/identity-check/identity-check.service';
import { ViewingMoneyService } from '@/modules/viewings/viewing-money.service';
import { StaffCan } from '@/modules/staff/staff-can';

@ApiTags('Bookings')
@Controller('bookings')
export class BookingsController {
  constructor(
    private readonly bookingsService: BookingsService,
    private readonly propertiesService: PropertiesService,
    private readonly landlordsService: LandlordsService,
    private readonly agentsService: AgentsService,
    private readonly viewingsService: ViewingMoneyService,
    private readonly identity: IdentityCheckService,
    private readonly documents: RequestDocumentsService,
    private readonly agentNotices: AgentNoticesService,
  ) {}

  @Post()
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: 'Create a new booking' })
  @ApiResponse({
    status: 201,
    description: 'Booking created successfully',
    type: BookingResponseDto,
  })
  @ApiResponse({ status: 400, description: 'Invalid booking data' })
  @ApiResponse({ status: 404, description: 'Property not found' })
  @ApiResponse({
    status: 409,
    description: 'User already has an active booking for this property',
  })
  async create(
    @Body() dto: CreateBookingDto,
    @CurrentUser() user: Users,
  ): Promise<BookingResponseDto> {
    const documents = await Promise.all((dto.documents ?? []).map((d) => this.documents.received(user.id, d)));
    const booking = await this.bookingsService.create(user.id, { ...dto, documents });
    if (await this.agentsService.agentLookingAfter(booking.propertyId)) {
      void this.agentNotices.notifyNewBooking(booking.id);
      return this.mapToResponseDto(booking, user);
    }
    return this.mapToResponseDto(await this.bookingsService.acceptByItself(booking), user);
  }

  /** Says beside each tenant whether TuCasa has checked their ID. */
  private async withIdChecks(dtos: BookingResponseDto[]): Promise<BookingResponseDto[]> {
    const checked = await this.identity.checkedAmong(dtos.map((d) => d.userId));
    for (const d of dtos) if (d.user) d.user.idChecked = checked.has(d.userId);
    return dtos;
  }

  /** The tenant sees which agent handles their booking; everyone else, the agent's share of the rent. */
  private async withAgent(booking: any, user: Users): Promise<BookingResponseDto> {
    const dto = this.mapToResponseDto(booking, user);
    if (booking.userId === user.id) {
      dto.agent = await this.agentsService.contactForBooking(booking);
    } else {
      dto.agentShare = await this.agentsService.shareForBooking(booking);
      await this.withIdChecks([dto]);
      if (dto.paidByAnother) dto.paidBy = await this.bookingsService.whoPaidFor(booking.propertyId);
    }
    return dto;
  }

  @Get()
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Get all bookings (Admin only)' })
  @ApiResponse({ status: 200, description: 'Bookings retrieved successfully' })
  async findAll(
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 50,
    @Query('status') status?: string,
    @Query('userId') userId?: string,
    @CurrentUser() user?: Users,
  ): Promise<any> {
    const result = await this.bookingsService.findAll(
      page,
      limit,
      status as BookingStatus,
      userId,
    );

    return {
      ...result,
      data: await this.withIdChecks(result.data.map((booking) => this.mapToResponseDto(booking, user))),
    };
  }

  @Get('check/:propertyId')
  @Roles([ROLE.TENANT])
  @ApiOperation({
    summary: 'Check if user has an active booking for a property',
  })
  @ApiResponse({
    status: 200,
    description: 'Returns booking status',
  })
  async checkUserBooking(
    @Param('propertyId') propertyId: string,
    @CurrentUser() user: Users,
  ): Promise<{ hasActiveBooking: boolean; booking?: BookingResponseDto }> {
    const hasActiveBooking = await this.bookingsService.hasActiveBooking(
      user.id,
      propertyId,
    );

    if (hasActiveBooking) {
      const booking = await this.bookingsService.getUserActiveBooking(
        user.id,
        propertyId,
      );
      return {
        hasActiveBooking: true,
        booking: booking ? this.mapToResponseDto(booking, user) : undefined,
      };
    }

    return { hasActiveBooking: false };
  }

  @Get('my')
  @Roles([ROLE.TENANT, ROLE.ADMIN])
  @ApiOperation({ summary: 'Get my bookings' })
  @ApiResponse({
    status: 200,
    description: 'Bookings retrieved successfully',
  })
  async getMyBookings(
    @CurrentUser() user: Users,
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 50,
    @Query('status') status?: string,
  ): Promise<any> {
    const result = await this.bookingsService.findUserBookings(
      user.id,
      page,
      limit,
      status as any,
    );

    return {
      ...result,
      data: await Promise.all(result.data.map((booking) => this.withAgent(booking, user))),
    };
  }

  @Get('property/:propertyId')
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty()
  @ApiOperation({ summary: 'Get bookings for a property (Landlord only)' })
  @ApiResponse({
    status: 200,
    description: 'Bookings retrieved successfully',
  })
  @ApiResponse({ status: 403, description: 'Access denied' })
  async getPropertyBookings(
    @Param('propertyId') propertyId: string,
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 50,
    @Query('status') status?: string,
    @CurrentUser() user?: Users,
  ): Promise<any> {
    const result = await this.bookingsService.findPropertyBookings(
      propertyId,
      page,
      limit,
      status as any,
    );

    return {
      ...result,
      data: await this.withIdChecks(result.data.map((booking) => this.mapToResponseDto(booking, user))),
    };
  }

  @Get('property/:propertyId/stats')
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @OwnsProperty()
  @ApiOperation({ summary: 'Get booking statistics for a property' })
  @ApiResponse({
    status: 200,
    description: 'Statistics retrieved successfully',
  })
  async getPropertyStats(
    @Param('propertyId') propertyId: string,
  ): Promise<any> {
    return this.bookingsService.getPropertyStats(propertyId);
  }

  @Get(':id')
  @Roles([ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @ApiOperation({ summary: 'Get booking by ID with full details' })
  @ApiResponse({
    status: 200,
    description: 'Booking retrieved successfully',
    type: BookingResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Booking not found' })
  async findById(
    @Param('id') id: string,
    @CurrentUser() user: Users,
  ): Promise<BookingResponseDto> {
    const booking = await this.bookingsService.findById(id);
    await this.assertCanViewBooking(booking, user);
    return this.withAgent(booking, user);
  }

  @Get('reference/:reference')
  @Roles([ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @ApiOperation({ summary: 'Get booking by reference with full details' })
  @ApiResponse({
    status: 200,
    description: 'Booking retrieved successfully',
    type: BookingResponseDto,
  })
  @ApiResponse({ status: 404, description: 'Booking not found' })
  async findByReference(
    @Param('reference') reference: string,
    @CurrentUser() user: Users,
  ): Promise<BookingResponseDto> {
    const booking = await this.bookingsService.findByReference(reference);
    await this.assertCanViewBooking(booking, user);
    return this.withAgent(booking, user);
  }

  /**
   * A booking (with the tenant's contact details) is visible to the tenant
   * who made it, the landlord who owns the property, an agent the landlord
   * lets handle bookings for it, and admins.
   */
  private async assertCanViewBooking(
    booking: { userId: string; propertyId: string; property?: { landlordId?: string } },
    user: Users,
  ): Promise<void> {
    if (user.role === ROLE.ADMIN || booking.userId === user.id) return;

    const landlord = await this.landlordsService.findByUserId(user.id);
    const landlordId =
      booking.property?.landlordId ??
      (await this.propertiesService.findById(booking.propertyId)).landlordId;
    if (landlord && landlordId === landlord.id) return;
    if (
      user.role === ROLE.AGENT &&
      (await this.agentsService.canAgentDo(user.id, booking.propertyId, 'bookings'))
    ) {
      return;
    }

    // 404 rather than 403 so booking ids/references can't be probed.
    throw new NotFoundException('Booking not found');
  }

  @Get('landlord/properties')
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @ApiOperation({
    summary: 'Get all properties with bookings for the landlord',
  })
  @ApiResponse({
    status: 200,
    description: 'Properties with bookings retrieved successfully',
  })
  @ApiResponse({ status: 403, description: 'Access denied' })
  async getLandlordPropertiesWithBookings(
    @CurrentUser() user: Users,
    @Query('page') page: number = 1,
    @Query('limit') limit: number = 50,
    @Query('hasBookings') hasBookings?: boolean,
  ): Promise<any> {
    const landlord = await this.landlordsService.findByUserId(user.id);

    if (!landlord) {
      throw new ForbiddenException('Landlord profile not found');
    }

    const result =
      await this.bookingsService.findLandlordPropertiesWithBookings(
        landlord.id,
        page,
        limit,
        hasBookings,
      );

    // Whose turn it is on a home an agent looks after.
    const data = await Promise.all(
      result.data.map(async (p) => ({ ...p, agentName: (await this.agentsService.agentLookingAfter(p.id))?.name ?? null })),
    );
    return { ...result, data };
  }

  @Put(':id/status')
  @StaffCan('cancel_booking', { item: 'booking', did: ({ name, body }) => `Changed booking ${name} to ${body.status}`, why: 'reason' })
  @Roles([ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @ApiOperation({ summary: 'Update booking status (Landlord/Admin only)' })
  @ApiResponse({
    status: 200,
    description: 'Booking status updated successfully',
    type: BookingResponseDto,
  })
  async updateStatus(
    @Param('id') id: string,
    @Body() dto: UpdateBookingStatusDto,
    @CurrentUser() user: Users,
  ): Promise<BookingResponseDto> {
    const booking = await this.bookingsService.findById(id);
    const property = await this.propertiesService.findById(booking.propertyId);
    const landlord = await this.landlordsService.findByUserId(user.id);

    const allowed =
      user.role === Role.ADMIN ||
      (!!landlord && property.landlordId === landlord.id) ||
      (user.role === Role.AGENT &&
        (await this.agentsService.canAgentDo(user.id, property.id, 'bookings')));
    if (!allowed) {
      throw new ForbiddenException(
        'You can only update bookings for properties you look after',
      );
    }
    await this.identity.assertAgent(user);
    // On a home an agent looks after, only the agent answers. The landlord
    // can undo the agent's yes (PUT :id/undo-approval) or take the home back.
    if (user.role === Role.LANDLORD) {
      const agent = await this.agentsService.agentLookingAfter(property.id);
      if (agent) {
        throw new ForbiddenException(
          `${agent.name ?? 'Your agent'} answers requests for this home. Take the home back from them to answer yourself.`,
        );
      }
    }

    const updatedBooking = await this.bookingsService.updateStatus(
      id,
      dto,
      user.id,
    );
    if (dto.status === BookingStatus.CANCELLED) {
      await this.viewingsService.cancelForBooking(id, 'landlord');
    }
    if (user.role === Role.AGENT) {
      void this.agentNotices.notifyAgentAnswered(id, user, dto.status);
    }
    return this.mapToResponseDto(updatedBooking, user);
  }

  @Get(':id/documents/:documentId/link')
  @Roles([ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT, ROLE.ADMIN])
  @Header('Cache-Control', 'no-store')
  @ApiOperation({ summary: 'A link to one document that stops working after five minutes' })
  async documentLink(@Param('id', ParseUUIDPipe) id: string, @Param('documentId') documentId: string, @CurrentUser() user: Users) {
    const booking = await this.bookingsService.findById(id);
    await this.assertCanViewBooking(booking, user);
    if (!seesDocuments(booking, user)) throw new NotFoundException('Document not found');
    return { url: await this.documents.link(booking, documentId) };
  }

  @Post(':id/documents/:documentId/ask-again')
  @Roles([ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: 'Ask the tenant for a document again' })
  async askAgain(@Param('id', ParseUUIDPipe) id: string, @Param('documentId') documentId: string, @Body() dto: AskAgainDto, @CurrentUser() user: Users) {
    await this.documents.askAgain(id, documentId, user, dto);
    return this.findById(id, user);
  }

  @Post(':id/documents/ask')
  @Roles([ROLE.LANDLORD, ROLE.AGENT])
  @ApiOperation({ summary: "Ask the tenant for a document that didn't come with their request" })
  async askForDocument(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AskForDocumentDto, @CurrentUser() user: Users) {
    await this.documents.ask(id, user, dto);
    return this.findById(id, user);
  }

  @Put(':id/documents/:documentId')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: "Send a document again, when it's been asked for" })
  async sendAgain(@Param('id', ParseUUIDPipe) id: string, @Param('documentId') documentId: string, @Body() dto: SentFileDto, @CurrentUser() user: Users) {
    await this.documents.sendAgain(id, documentId, user.id, dto);
    return this.findById(id, user);
  }

  @Put(':id/undo-approval')
  @Roles([ROLE.LANDLORD])
  @ApiOperation({ summary: "Landlord undoes their agent's yes, before the tenant pays" })
  async undoApproval(
    @Param('id') id: string,
    @Body() dto: UndoApprovalDto,
    @CurrentUser() user: Users,
  ): Promise<BookingResponseDto> {
    const booking = await this.bookingsService.findById(id);
    const property = await this.propertiesService.findById(booking.propertyId);
    const landlord = await this.landlordsService.findByUserId(user.id);
    if (!landlord || property.landlordId !== landlord.id) {
      throw new NotFoundException('Booking not found');
    }
    const updated = await this.bookingsService.undoApproval(booking, user.id, dto.reason, dto.note);
    await this.viewingsService.cancelForBooking(booking.id, 'landlord');
    void this.agentNotices.notifyApprovalUndone(booking.id, dto.reason, dto.note);
    return this.mapToResponseDto(updated, user);
  }

  @Put(':id/cancel')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: 'Cancel a booking' })
  @ApiResponse({
    status: 200,
    description: 'Booking cancelled successfully',
    type: BookingResponseDto,
  })
  async cancelBooking(
    @Param('id') id: string,
    @Body('reason') reason: string,
    @CurrentUser() user: Users,
  ): Promise<BookingResponseDto> {
    const booking = await this.bookingsService.cancelBooking(
      id,
      user.id,
      reason,
    );
    await this.viewingsService.cancelForBooking(id, 'tenant');
    return this.mapToResponseDto(booking, user);
  }

  /**
   * Map Booking entity to BookingResponseDto with property, user,
   * and computed payment information.
   */
  private mapToResponseDto(booking: any, viewer?: Pick<Users, 'id' | 'role'>): BookingResponseDto {
    const response: BookingResponseDto = {
      id: booking.id,
      bookingReference: booking.bookingReference,
      userId: booking.userId,
      propertyId: booking.propertyId,
      moveInDate: booking.moveInDate,
      numberOfPeople: booking.numberOfPeople,
      status: booking.status,
      specialRequests: booking.specialRequests,
      documents: seesDocuments(booking, viewer) ? booking.documents?.map((d) => documentFor(booking, d, viewer)) : [],
      documentsAsked: booking.documentsAsked ?? [],
      confirmedAt: booking.confirmedAt,
      confirmedBy: booking.confirmedBy,
      cancelledAt: booking.cancelledAt,
      cancellationReason: booking.cancellationReason,
      completedAt: booking.completedAt,
      createdAt: booking.createdAt,
      updatedAt: booking.updatedAt,
      // "Approved until": the tenant views and pays by then.
      approvedUntil: booking.paymentWindowExpiresAt,
      // The landlord undid their agent's yes (reason goes to the agent only).
      undone: !!booking.undoneAt,
      renewedFromId: booking.renewedFromId ?? null,
      // Someone else paid for the home first.
      paidByAnother: booking.status === BookingStatus.CANCELLED && booking.cancellationReason === RENTED_TO_ANOTHER,
      passReason: booking.passReason ?? null,
    };

    // ─── Compute payment status from the payments relation ────
    // One for another year isn't about this booking, until it goes through and gets its own.
    const payments: any[] = (booking.payments || []).filter((p) => !p.renewalId || booking.renewedFromId);

    const latestPayment = payments
      .slice()
      .sort(
        (a, b) =>
          new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )[0];

    const successfulPayment = payments.find((p) => p.status === 'SUCCESS');
    const decisivePayment = successfulPayment || latestPayment;

    // A refunded payment is REVERSED; if nothing else succeeded, say so.
    const refundedPayment = !successfulPayment
      ? payments.find((p) => p.status === 'REVERSED')
      : undefined;

    if (refundedPayment) {
      response.paymentStatus = 'REFUNDED';
      response.paidAt = refundedPayment.paidAt;
      response.paymentReference =
        refundedPayment.paystackReference || refundedPayment.reference;
    } else if (!decisivePayment) {
      response.paymentStatus = 'UNPAID';
    } else {
      switch (decisivePayment.status) {
        case 'SUCCESS':
          response.paymentStatus = 'PAID';
          response.paidAt = decisivePayment.paidAt;
          response.paymentReference =
            decisivePayment.paystackReference || decisivePayment.reference;
          break;
        case 'PENDING':
        case 'PROCESSING':
          response.paymentStatus = 'PENDING';
          response.paymentReference = decisivePayment.reference;
          break;
        case 'FAILED':
        case 'ABANDONED':
          response.paymentStatus = 'FAILED';
          break;
        case 'REQUIRES_REVIEW':
          response.paymentStatus = 'REQUIRES_REVIEW';
          break;
        default:
          response.paymentStatus = 'PENDING';
      }
    }

    // Add property data if loaded
    if (booking.property) {
      response.property = {
        id: booking.property.id,
        address: booking.property.address,
        lga: booking.property.lga,
        state: booking.property.state,
        country: booking.property.country,
        // What they agreed to pay, even if the listing has changed since.
        price: booking.agreedRent ?? booking.property.price,
        period: booking.property.period,
        currency: booking.property.currency,
        propertyType: booking.property.propertyType,
        title: booking.property.title,
        flat: booking.status === BookingStatus.COMPLETED ? booking.property.flat : null,
        listingType: booking.property.listingType,
        status: booking.property.status,
        media: booking.property.media
          ? {
              imageUrls: booking.property.media.imageUrls || [],
              videoUrl: booking.property.media.videoUrl || null,
              youtubeUrl: booking.property.media.youtubeUrl || null,
            }
          : undefined,
      };
    }

    // Add user data if loaded
    if (booking.user) {
      response.user = {
        id: booking.user.id,
        firstName: booking.user.firstName,
        lastName: booking.user.lastName,
        email: booking.user.email,
        phoneNumber: booking.user.phoneNumber,
        occupation: booking.user.occupation,
        image: booking.user.image ?? null,
        joinedAt: booking.user.createdAt,
      };
    }

    return response;
  }
}