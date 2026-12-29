// common/dto/agent.dto.ts
import {
  ArrayMaxSize, IsArray, IsBoolean, IsEmail, IsEnum, IsOptional, IsString, IsUUID, Max, Min, IsNumber, MaxLength, Matches, ValidateNested, ValidateIf, IsIn,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AgentKind,
  AgentStatus,
} from '@entities/agent/agent-profile.entity';
import { AssignmentStatus } from '@entities/agent/agent-assignment.entity';
import { AgentRequestStatus } from '@entities/agent/agent-request.entity';
import { BookingStatus } from '@entities/booking/booking.entity';
import { AllocationStatus } from '@entities/payments';

export class AgentPermissionsDto {
  @IsBoolean() bookings: boolean;
  @IsBoolean() messages: boolean;
  @IsBoolean() listings: boolean;
  @IsBoolean() viewings: boolean;
}

/** Admin: make an existing account a TuCasa caretaker. */
export class CreateTucasaAgentDto {
  @ApiProperty({ example: 'ada@example.com' })
  @IsEmail()
  email: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(32)
  phoneNumber?: string;

  @ApiPropertyOptional({ example: 'Lekki, Ajah' })
  @IsOptional() @IsString() @MaxLength(200)
  areas?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000)
  bio?: string;
}

export class UpdateAgentDto {
  @ApiPropertyOptional({ enum: AgentStatus })
  @IsOptional() @IsEnum(AgentStatus)
  status?: AgentStatus;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(32)
  phoneNumber?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200)
  areas?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000)
  bio?: string;
}

export class AgentListQueryDto {
  @IsOptional() @IsEnum(AgentKind) kind?: AgentKind;
  @IsOptional() @IsEnum(AgentStatus) status?: AgentStatus;
}

/** Admin: assign a TuCasa caretaker to a landlord. */
export class CreateAssignmentDto {
  @ApiProperty() @IsUUID() landlordId: string;
  @ApiProperty() @IsUUID() agentId: string;

  @ApiPropertyOptional({ type: [String], description: 'Omit for all properties' })
  @IsOptional() @IsArray() @IsUUID('all', { each: true })
  propertyIds?: string[];

  @ApiPropertyOptional({ type: AgentPermissionsDto })
  @IsOptional() @ValidateNested() @Type(() => AgentPermissionsDto)
  permissions?: AgentPermissionsDto;
}

export class AssignmentListQueryDto {
  @IsOptional() @IsUUID() landlordId?: string;
  @IsOptional() @IsUUID() agentId?: string;
  @IsOptional() @IsEnum(AssignmentStatus) status?: AssignmentStatus;
}

/** Landlord: ask TuCasa for a caretaker. */
export class CreateAgentRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000)
  note?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(200)
  areas?: string;

  @ApiPropertyOptional({ type: [String], description: 'Omit for all properties' })
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsUUID('all', { each: true })
  propertyIds?: string[];

  @ApiPropertyOptional({ description: 'Also the homes they list later in the same areas' })
  @IsOptional() @IsBoolean()
  forNewHomes?: boolean;
}

export class AgentRequestListQueryDto {
  @IsOptional() @IsEnum(AgentRequestStatus) status?: AgentRequestStatus;
}

export class AssignRequestDto {
  @ApiProperty() @IsUUID() agentId: string;

  @ApiPropertyOptional({ type: AgentPermissionsDto })
  @IsOptional() @ValidateNested() @Type(() => AgentPermissionsDto)
  permissions?: AgentPermissionsDto;
}

export class DeclineRequestDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(1000)
  reason?: string;
}

/** Landlord: invite their own (personal) agent by email. */
export class InviteAgentDto {
  @ApiProperty({ example: 'agent@example.com' })
  @IsEmail()
  email: string;

  @ApiProperty({ example: 10, description: 'Share of the rent, in percent' })
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(50)
  commissionPct: number;

  @ApiPropertyOptional({ type: AgentPermissionsDto })
  @IsOptional() @ValidateNested() @Type(() => AgentPermissionsDto)
  permissions?: AgentPermissionsDto;

  @ApiPropertyOptional({ type: [String], description: 'Omit for all properties' })
  @IsOptional() @IsArray() @IsUUID('all', { each: true })
  propertyIds?: string[];

  @ApiPropertyOptional({ description: 'The landlord checks new homes and changes before TuCasa does' })
  @IsOptional() @IsBoolean()
  checksListings?: boolean;
}

/** Landlord: change what an agent may do (and a personal agent's share). */
export class UpdateAssignmentDto {
  @ApiPropertyOptional() @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(50)
  commissionPct?: number;

  @ApiPropertyOptional({ type: AgentPermissionsDto })
  @IsOptional() @ValidateNested() @Type(() => AgentPermissionsDto)
  permissions?: AgentPermissionsDto;

  @ApiPropertyOptional({ type: [String], description: 'Empty or omitted for all properties' })
  @IsOptional() @IsArray() @IsUUID('all', { each: true })
  propertyIds?: string[];

  @ApiPropertyOptional({ description: 'The landlord checks new homes and changes before TuCasa does' })
  @IsOptional() @IsBoolean()
  checksListings?: boolean;
}

/** Anyone signing up as an agent during onboarding. */
export class ApplyAgentDto {
  @ApiProperty({ enum: AgentKind })
  @IsEnum(AgentKind)
  kind: AgentKind;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(32)
  phoneNumber?: string;

  @ApiPropertyOptional({ example: 'Lekki, Ajah' })
  @IsOptional() @IsString() @MaxLength(200)
  areas?: string;

  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(2000)
  bio?: string;

  @ApiPropertyOptional({ enum: ['experienced', 'some', 'new'] })
  @IsOptional() @IsIn(['experienced', 'some', 'new'])
  experience?: 'experienced' | 'some' | 'new';

  @ApiPropertyOptional({ description: 'Government ID, from POST /uploads/document' })
  @IsOptional() @IsString() @MaxLength(1000)
  idDocumentUrl?: string;

  @ApiPropertyOptional({ description: 'Invite code from TuCasa' })
  @IsOptional() @IsString() @MaxLength(32)
  code?: string;
}

export class AgentBookingsQueryDto {
  @IsOptional() @IsEnum(BookingStatus) status?: BookingStatus;
}

/** Agent: where TuCasa should send their commission. */
export class PayoutDetailsDto {
  @ApiPropertyOptional({ description: 'Paystack bank code; the account is then checked with the bank' })
  @IsOptional() @IsString() @MaxLength(20)
  bankCode?: string;

  @ApiPropertyOptional() @ValidateIf((o) => !o.bankCode) @IsString() @MaxLength(100)
  bankName?: string;

  @ApiProperty({ example: '0123456789' })
  @IsString() @Matches(/^\d{10}$/, { message: 'Account number must be 10 digits' })
  accountNumber: string;

  @ApiPropertyOptional() @ValidateIf((o) => !o.bankCode) @IsString() @MaxLength(120)
  accountName?: string;
}

/** Admin: record that an agent's commission was sent. */
export class MarkCommissionPaidDto {
  @ApiProperty({ description: 'Bank transfer or payout reference' })
  @IsString() @MaxLength(120)
  reference: string;
}

export class CommissionListQueryDto {
  @IsOptional() @IsEnum(AllocationStatus) status?: AllocationStatus;
}

/** The agent's own checklist for a home: send only what changed. */
export class AgentChecksDto {
  @IsOptional() @IsBoolean() photos?: boolean;
  @IsOptional() @IsBoolean() meter?: boolean;
  @IsOptional() @IsBoolean() keys?: boolean;
}
