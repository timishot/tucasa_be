//
//
// // common/dto/booking.dto.ts
// import {
//   IsEnum,
//   IsOptional,
//   IsString,
//   IsUUID,
//   IsDate,
//   IsNumber,
//   IsArray,
//   ValidateNested,
//   Min,
//   Max,
// } from 'class-validator';
// import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
// import { Type } from 'class-transformer';
// import { BookingStatus } from '@entities/booking/booking.entity';
//
// export class CreateBookingDto {
//   @ApiProperty()
//   @IsUUID()
//   propertyId: string;
//
//   @ApiProperty({ example: '2024-06-15' })
//   @IsDate()
//   @Type(() => Date)
//   moveInDate: Date;
//
//   @ApiProperty({ example: 2, minimum: 1, maximum: 20 })
//   @IsNumber()
//   @Min(1)
//   @Max(20)
//   numberOfPeople: number;
//
//   @ApiPropertyOptional()
//   @IsOptional()
//   @IsString()
//   specialRequests?: string;
//
//   @ApiPropertyOptional({ type: 'array', items: { type: 'object' } })
//   @IsOptional()
//   @IsArray()
//   documents?: Array<{
//     name: string;
//     type: string;
//     url: string;
//   }>;
// }
//
// export class UpdateBookingStatusDto {
//   @ApiProperty({ enum: BookingStatus })
//   @IsEnum(BookingStatus)
//   status: BookingStatus;
//
//   @ApiPropertyOptional()
//   @IsOptional()
//   @IsString()
//   cancellationReason?: string;
// }
//
// // Document DTO
// export class DocumentDto {
//   @ApiProperty()
//   id: string;
//
//   @ApiProperty()
//   name: string;
//
//   @ApiProperty()
//   type: string;
//
//   @ApiProperty()
//   url: string;
//
//   @ApiProperty()
//   uploadedAt: Date;
// }
//
// // Media DTO
// export class PropertyMediaDto {
//   @ApiProperty({ type: [String] })
//   imageUrls: string[];
//
//   @ApiProperty({ nullable: true })
//   videoUrl: string | null;
//
//   @ApiProperty({ nullable: true })
//   youtubeUrl: string | null;
// }
//
// // Property Brief DTO
// export class PropertyBriefDto {
//   @ApiProperty()
//   id: string;
//
//   @ApiProperty()
//   address: string;
//
//   @ApiProperty()
//   lga: string;
//
//   @ApiProperty()
//   state: string;
//
//   @ApiProperty()
//   country: string;
//
//   @ApiPropertyOptional()
//   price: string;
//
//   @ApiPropertyOptional()
//   currency: string;
//
//   @ApiPropertyOptional()
//   propertyType: string;
//
//   @ApiPropertyOptional()
//   listingType: string;
//
//   @ApiPropertyOptional()
//   status?: string;
//
//   @ApiPropertyOptional({ type: () => PropertyMediaDto })
//   @ValidateNested()
//   @Type(() => PropertyMediaDto)
//   media?: PropertyMediaDto;
// }
//
// // User Brief DTO
// export class UserBriefDto {
//   @ApiProperty()
//   id: string;
//
//   @ApiProperty()
//   firstName: string;
//
//   @ApiProperty()
//   lastName: string;
//
//   @ApiProperty()
//   email: string;
//
//   @ApiPropertyOptional()
//   phoneNumber?: string;
// }
//
// // Main Booking Response DTO
// export class BookingResponseDto {
//   @ApiProperty()
//   id: string;
//
//   @ApiProperty()
//   bookingReference: string;
//
//   @ApiProperty()
//   userId: string;
//
//   @ApiProperty()
//   propertyId: string;
//
//   @ApiProperty()
//   @Type(() => Date)
//   moveInDate: Date;
//
//   @ApiProperty()
//   numberOfPeople: number;
//
//   @ApiProperty({ enum: BookingStatus })
//   status: BookingStatus;
//
//   @ApiPropertyOptional()
//   @IsOptional()
//   @IsString()
//   specialRequests?: string;
//
//   @ApiPropertyOptional({ type: [DocumentDto] })
//   @ValidateNested({ each: true })
//   @Type(() => DocumentDto)
//   documents?: DocumentDto[];
//
//   @ApiPropertyOptional()
//   @Type(() => Date)
//   confirmedAt: Date;
//
//   @ApiPropertyOptional()
//   confirmedBy?: string;
//
//   @ApiPropertyOptional()
//   @Type(() => Date)
//   cancelledAt: Date;
//
//   @ApiPropertyOptional()
//   cancellationReason?: string;
//
//   @ApiPropertyOptional()
//   @Type(() => Date)
//   completedAt: Date;
//
//   @ApiProperty()
//   @Type(() => Date)
//   createdAt: Date;
//
//   @ApiProperty()
//   @Type(() => Date)
//   updatedAt: Date;
//
//   @ApiPropertyOptional({
//     enum: ['UNPAID', 'PENDING', 'PAID', 'FAILED', 'REQUIRES_REVIEW'],
//     description: 'Payment state derived from the latest payment record',
//   })
//   paymentStatus?: 'UNPAID' | 'PENDING' | 'PAID' | 'FAILED' | 'REQUIRES_REVIEW';
//
//   @ApiPropertyOptional({
//     description: 'Paystack or internal payment reference',
//   })
//   paymentReference?: string;
//
//   @ApiPropertyOptional({ description: 'When the successful payment was made' })
//   paidAt?: Date | null;
//
//   @ApiPropertyOptional({ type: () => PropertyBriefDto })
//   @ValidateNested()
//   @Type(() => PropertyBriefDto)
//   property?: PropertyBriefDto;
//
//   @ApiPropertyOptional({ type: () => UserBriefDto })
//   @ValidateNested()
//   @Type(() => UserBriefDto)
//   user?: UserBriefDto;
// }
//
// // Recent Booking DTO for landlord properties
// export class RecentBookingDto {
//   @ApiProperty()
//   id: string;
//
//   @ApiProperty()
//   bookingReference: string;
//
//   @ApiProperty({ enum: BookingStatus })
//   status: BookingStatus;
//
//   @ApiProperty()
//   @Type(() => Date)
//   moveInDate: Date;
//
//   @ApiProperty()
//   numberOfPeople: number;
//
//   @ApiProperty()
//   @Type(() => Date)
//   createdAt: Date;
//
//   @ApiProperty({ type: () => UserBriefDto })
//   @ValidateNested()
//   @Type(() => UserBriefDto)
//   user: UserBriefDto;
// }
//
// // Booking Stats DTO
// export class BookingStatsDto {
//   @ApiProperty()
//   total: number;
//
//   @ApiProperty()
//   pending: number;
//
//   @ApiProperty()
//   confirmed: number;
//
//   @ApiProperty()
//   completed: number;
//
//   @ApiProperty()
//   cancelled: number;
//
//   @ApiProperty()
//   rejected: number;
// }
//
// // Property With Bookings DTO
// export class PropertyWithBookingsDto {
//   @ApiProperty()
//   id: string;
//
//   @ApiProperty()
//   address: string;
//
//   @ApiProperty()
//   lga: string;
//
//   @ApiProperty()
//   state: string;
//
//   @ApiProperty()
//   country: string;
//
//   @ApiProperty()
//   status: string;
//
//   @ApiPropertyOptional()
//   price?: string;
//
//   @ApiPropertyOptional()
//   currency?: string;
//
//   @ApiPropertyOptional()
//   propertyType?: string;
//
//   @ApiPropertyOptional()
//   listingType?: string;
//
//   @ApiProperty({ type: () => BookingStatsDto })
//   @ValidateNested()
//   @Type(() => BookingStatsDto)
//   bookingStats: BookingStatsDto;
//
//   @ApiProperty({ type: [RecentBookingDto] })
//   @ValidateNested({ each: true })
//   @Type(() => RecentBookingDto)
//   recentBookings: RecentBookingDto[];
//
//   @ApiPropertyOptional({ type: () => PropertyMediaDto })
//   @ValidateNested()
//   @Type(() => PropertyMediaDto)
//   media?: PropertyMediaDto;
//
//   @ApiProperty()
//   @Type(() => Date)
//   createdAt: Date;
//
//   @ApiProperty()
//   @Type(() => Date)
//   updatedAt: Date;
// }

// common/dto/booking.dto.ts
import {
  ArrayMinSize,
  IsIn,
  ArrayMaxSize,
  MaxLength,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  IsDate,
  IsNumber,
  IsArray,
  ValidateNested,
  Min,
  Max,
} from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ASK_AGAIN_WHY, type AskAgainWhy, type AskedDocument, BookingStatus } from '@entities/booking/booking.entity';

/** A file the tenant has uploaded (POST /uploads/document) for one of the documents a home asks for. */
export class SentFileDto {
  @ApiProperty()
  @IsString()
  @MaxLength(500)
  url: string;

  @ApiPropertyOptional({ example: 'nin-slip.pdf' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  fileName?: string;
}

export class SentDocumentDto extends SentFileDto {
  @ApiProperty({ example: 'Proof of identity' })
  @IsString()
  @MaxLength(100)
  name: string;

  @ApiProperty()
  @IsString()
  @MaxLength(60)
  type: string;
}

export class CreateBookingDto {
  @ApiProperty()
  @IsUUID()
  propertyId: string;

  @ApiProperty({ example: '2024-06-15' })
  @IsDate()
  @Type(() => Date)
  moveInDate: Date;

  @ApiProperty({ example: 2, minimum: 1, maximum: 20 })
  @IsNumber()
  @Min(1)
  @Max(20)
  numberOfPeople: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  specialRequests?: string;

  @ApiPropertyOptional({ type: () => [SentDocumentDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => SentDocumentDto)
  documents?: SentDocumentDto[];
}

export class AskAgainDto {
  @ApiProperty({ enum: ASK_AGAIN_WHY, isArray: true })
  @IsArray()
  @ArrayMinSize(1, { message: "Pick what's wrong with it" })
  @IsIn(ASK_AGAIN_WHY, { each: true })
  why: AskAgainWhy[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

/** Documents a tenant can be asked for, by kind. */
export const DOCUMENT_NAMES: Record<string, string> = {
  id: 'Proof of identity',
  employment: 'Proof of what you do',
  income: 'Proof of income',
  enrollment: 'Proof of enrollment',
  reference: 'Letter from your last landlord',
  guarantor: 'Guarantor form',
};

export class AskForDocumentDto {
  @ApiProperty({ enum: Object.keys(DOCUMENT_NAMES) })
  @IsIn(Object.keys(DOCUMENT_NAMES), { message: 'Pick which document you need' })
  type: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class UpdateBookingStatusDto {
  @ApiProperty({ enum: BookingStatus })
  @IsEnum(BookingStatus)
  status: BookingStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  cancellationReason?: string;
}

export class DocumentDto {
  @ApiProperty() id: string;
  @ApiProperty() name: string;
  @ApiProperty() type: string;
  @ApiPropertyOptional({ description: "Only in the tenant's own answers, to send it with another request" }) url?: string;
  @ApiProperty() uploadedAt: Date;
}

export class PropertyMediaDto {
  @ApiProperty({ type: [String] }) imageUrls: string[];
  @ApiProperty({ nullable: true }) videoUrl: string | null;
  @ApiProperty({ nullable: true }) youtubeUrl: string | null;
}

export class PropertyBriefDto {
  @ApiProperty() id: string;
  @ApiProperty() address: string;
  @ApiProperty() lga: string;
  @ApiProperty() state: string;
  @ApiProperty() country: string;
  @ApiPropertyOptional() price: string;
  /** Months in one paid stay. */
  @ApiPropertyOptional() period?: number;
  @ApiPropertyOptional() currency: string;
  @ApiPropertyOptional() propertyType: string;
  @ApiPropertyOptional() listingType: string;
  @ApiPropertyOptional() title?: string | null;
  /** The flat or room number, once it's paid for. */
  @ApiPropertyOptional() flat?: string | null;
  @ApiPropertyOptional() status?: string;
  @ApiPropertyOptional({ type: () => PropertyMediaDto })
  @ValidateNested()
  @Type(() => PropertyMediaDto)
  media?: PropertyMediaDto;
}

export class UserBriefDto {
  @ApiProperty() id: string;
  @ApiProperty() firstName: string;
  @ApiProperty() lastName: string;
  @ApiProperty() email: string;
  @ApiPropertyOptional() phoneNumber?: string;
  /** TuCasa has checked this tenant's ID. */
  @ApiPropertyOptional() idChecked?: boolean;
  /** What they do, in their own words. */
  @ApiPropertyOptional() occupation?: string | null;
  @ApiPropertyOptional() image?: string | null;
  @ApiPropertyOptional() joinedAt?: Date;
}

export class BookingResponseDto {
  @ApiPropertyOptional() approvedUntil?: Date | null;
  /** Another year in the same home: the booking for the year before. */
  @ApiPropertyOptional() renewedFromId?: string | null;
  @ApiPropertyOptional() undone?: boolean;
  @ApiPropertyOptional({ description: 'Someone else paid for the home first' }) paidByAnother?: boolean;
  @ApiPropertyOptional({ description: 'Landlord and agent only: who paid first, and when' }) paidBy?: { name: string | null; at: Date | null } | null;
  @ApiPropertyOptional({ description: 'Asked for, not sent yet' }) documentsAsked?: AskedDocument[];
  @ApiPropertyOptional({ description: 'Why the tenant passed after seeing it' }) passReason?: string | null;

  /** Everyone but the tenant: what an agent takes from the landlord's rent, if one does. */
  @ApiPropertyOptional()
  agentShare?: { name: string | null; pct: number } | null;

  /** Tenant views: the agent handling this booking, if any. */
  @ApiPropertyOptional()
  agent?: {
    name: string;
    kind: string;
    image: string | null;
    email: string | null;
    phoneNumber: string | null;
  } | null;

  @ApiProperty() id: string;
  @ApiProperty() bookingReference: string;
  @ApiProperty() userId: string;
  @ApiProperty() propertyId: string;

  @ApiProperty()
  @Type(() => Date)
  moveInDate: Date;

  @ApiProperty() numberOfPeople: number;

  @ApiProperty({ enum: BookingStatus })
  status: BookingStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  specialRequests?: string;

  @ApiPropertyOptional({ type: [DocumentDto] })
  @ValidateNested({ each: true })
  @Type(() => DocumentDto)
  documents?: DocumentDto[];

  @ApiPropertyOptional() @Type(() => Date) confirmedAt: Date;
  @ApiPropertyOptional() confirmedBy?: string;
  @ApiPropertyOptional() @Type(() => Date) cancelledAt: Date;
  @ApiPropertyOptional() cancellationReason?: string;
  @ApiPropertyOptional() @Type(() => Date) completedAt: Date;

  @ApiPropertyOptional({
    description: 'Deadline by which the tenant must pay (confirmedAt + 2 days)',
  })
  @Type(() => Date)
  paymentWindowExpiresAt?: Date | null;

  @ApiProperty() @Type(() => Date) createdAt: Date;
  @ApiProperty() @Type(() => Date) updatedAt: Date;

  @ApiPropertyOptional({
    enum: ['UNPAID', 'PENDING', 'PAID', 'FAILED', 'REQUIRES_REVIEW', 'REFUNDED'],
  })
  paymentStatus?: 'UNPAID' | 'PENDING' | 'PAID' | 'FAILED' | 'REQUIRES_REVIEW' | 'REFUNDED';

  @ApiPropertyOptional() paymentReference?: string;
  @ApiPropertyOptional() paidAt?: Date | null;

  @ApiPropertyOptional({ type: () => PropertyBriefDto })
  @ValidateNested()
  @Type(() => PropertyBriefDto)
  property?: PropertyBriefDto;

  @ApiPropertyOptional({ type: () => UserBriefDto })
  @ValidateNested()
  @Type(() => UserBriefDto)
  user?: UserBriefDto;
}

export class RecentBookingDto {
  @ApiProperty() id: string;
  @ApiProperty() bookingReference: string;
  @ApiProperty({ enum: BookingStatus }) status: BookingStatus;
  @ApiProperty() @Type(() => Date) moveInDate: Date;
  @ApiProperty() numberOfPeople: number;
  @ApiProperty() @Type(() => Date) createdAt: Date;
  @ApiProperty({ type: () => UserBriefDto })
  @ValidateNested()
  @Type(() => UserBriefDto)
  user: UserBriefDto;
}

export class BookingStatsDto {
  @ApiProperty() total: number;
  @ApiProperty() pending: number;
  @ApiProperty() confirmed: number;
  @ApiProperty() completed: number;
  @ApiProperty() cancelled: number;
  @ApiProperty() rejected: number;
  @ApiProperty() expired: number;  // ← NEW
}

export class PropertyWithBookingsDto {
  @ApiProperty() id: string;
  @ApiProperty() address: string;
  @ApiProperty() lga: string;
  @ApiProperty() state: string;
  @ApiProperty() country: string;
  @ApiProperty() status: string;
  @ApiPropertyOptional() price?: string;
  @ApiPropertyOptional() currency?: string;
  @ApiPropertyOptional() propertyType?: string;
  @ApiPropertyOptional() listingType?: string;
  @ApiProperty({ type: () => BookingStatsDto })
  @ValidateNested()
  @Type(() => BookingStatsDto)
  bookingStats: BookingStatsDto;
  @ApiProperty({ type: [RecentBookingDto] })
  @ValidateNested({ each: true })
  @Type(() => RecentBookingDto)
  recentBookings: RecentBookingDto[];
  @ApiPropertyOptional({ type: () => PropertyMediaDto })
  @ValidateNested()
  @Type(() => PropertyMediaDto)
  media?: PropertyMediaDto;
  @ApiProperty() @Type(() => Date) createdAt: Date;
  @ApiProperty() @Type(() => Date) updatedAt: Date;
}