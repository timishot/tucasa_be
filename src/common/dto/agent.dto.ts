// common/dto/agent.dto.ts
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AgentKind,
  AgentStatus,
} from '@entities/agent/agent-profile.entity';
import { AssignmentStatus } from '@entities/agent/agent-assignment.entity';
import { AgentRequestStatus } from '@entities/agent/agent-request.entity';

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
