import { REPORT_WHY, type ReportWhy } from '@entities/message/message-report.entity';
import { Type } from 'class-transformer';
import { IsBoolean, IsEmail, IsISO8601, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min } from 'class-validator';

/** Every staff list can be searched, paged and narrowed to a city or zone. */
export class ListDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @IsString() @MaxLength(100) search?: string;
  @IsOptional() @IsString() @MaxLength(60) city?: string;
  @IsOptional() @IsString() @MaxLength(60) zoneId?: string;
}

/** The last 7 days, this month or last month. */
export const WHENS = ['week', 'month', 'last_month'] as const;
export type When = (typeof WHENS)[number];

export const BOOKING_TABS = ['incoming', 'active', 'finished', 'cancelled'] as const;
export class BookingsDto extends ListDto {
  @IsOptional() @IsIn(BOOKING_TABS as unknown as string[]) tab?: (typeof BOOKING_TABS)[number];
  @IsOptional() @IsIn(['waiting', 'to_pay', 'paid', 'refund']) step?: 'waiting' | 'to_pay' | 'paid' | 'refund';
  /** Homes this agent ran when the tenant asked. */
  @IsOptional() @IsUUID() agentId?: string;
  /** When the tenant asked. */
  @IsOptional() @IsIn(WHENS as unknown as string[]) when?: When;
}

export class UsersDto extends ListDto {
  @IsOptional() @IsIn(['tenant', 'landlord', 'agent']) role?: string;
  @IsOptional() @IsIn(['all', 'waiting', 'missing']) checks?: 'all' | 'waiting' | 'missing';
  @IsOptional() @IsIn(['yes']) suspended?: 'yes';
}

export class LandlordsDto extends ListDto {
  @IsOptional() @IsIn(['agent', 'self', 'wants']) managed?: 'agent' | 'self' | 'wants';
  @IsOptional() @IsIn(['all', 'waiting', 'missing']) checks?: 'all' | 'waiting' | 'missing';
}

export const HOME_TABS = ['all', 'review', 'live', 'rented', 'hidden', 'flagged', 'ours'] as const;
export class HomesDto extends ListDto {
  @IsOptional() @IsIn(HOME_TABS as unknown as string[]) tab?: (typeof HOME_TABS)[number];
  @IsOptional() @IsIn(['needs_visit', 'agent', 'landlord']) kind?: 'needs_visit' | 'agent' | 'landlord';
}

export class PaymentsDto extends ListDto {
  @IsOptional() @IsIn(['paid', 'failed', 'refund', 'to_refund', 'refunded']) status?: 'paid' | 'failed' | 'refund' | 'to_refund' | 'refunded';
  /** One tenant's payments. */
  @IsOptional() @IsUUID() tenantId?: string;
  @IsOptional() @IsIn(['CARD', 'BANK', 'USSD', 'QR', 'MOBILE_MONEY']) method?: string;
  @IsOptional() @IsIn(WHENS as unknown as string[]) when?: When;
}

export class PayoutsDto extends ListDto {
  @IsOptional() @IsIn(['due', 'sent', 'failed', 'held', 'back']) tab?: 'due' | 'sent' | 'failed' | 'held' | 'back';
  /** One agent's commissions. */
  @IsOptional() @IsUUID() agentId?: string;
}

export class LedgerDto extends ListDto {
  @IsOptional() @Matches(/^\d{4}-\d{2}$/) month?: string;
  @IsOptional() @IsIn(['in', 'out', 'fees']) kind?: 'in' | 'out' | 'fees';
}

export class AgentsDto extends ListDto {
  @IsOptional() @IsIn(['active', 'new', 'slow', 'paused']) show?: 'active' | 'new' | 'slow' | 'paused';
}

export class ApplicationsDto extends ListDto {
  @IsOptional() @IsIn(['pending', 'active', 'rejected']) status?: 'pending' | 'active' | 'rejected';
}

export class ChecksDto extends ListDto {
  @IsOptional() @IsIn(['waiting', 'approved', 'rejected']) status?: 'waiting' | 'approved' | 'rejected';
}

export class MonthDto {
  @IsOptional() @IsString() @MaxLength(60) city?: string;
  @Matches(/^\d{4}-\d{2}$/) month: string;
}

export class DayDto {
  @IsOptional() @IsString() @MaxLength(60) city?: string;
  @IsISO8601({ strict: true }) @Length(10, 10) day: string;
}

export class SearchDto {
  @IsString() @Length(2, 100) q: string;
}

export class OverviewDto {
  @IsOptional() @IsString() @MaxLength(60) city?: string;
}

export class NoteDto {
  @IsString() @Length(2, 1000) text: string;
}

export class SuspendDto {
  @IsString() @Length(3, 500) why: string;
}

export class GiveToDto {
  @IsUUID() staffId: string;
}

export class FlagsDto extends ListDto {
  /** Left out, only the ones still to decide. */
  @IsOptional() @IsIn(['decided']) tab?: 'decided';
}

export class FlagCallDto {
  @IsOptional() @IsISO8601({ strict: true }) at?: string;
  @IsOptional() @IsBoolean() done?: boolean;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

export class HelpDto extends ListDto {
  @IsOptional() @IsIn(['open', 'solved']) status?: 'open' | 'solved';
}

export class ReportsDto extends ListDto {
  @IsOptional() @IsIn(['waiting', 'closed']) status?: 'waiting' | 'closed';
}

export class ReplyDto {
  @IsString() @Length(1, 4000) text: string;
}

export class DecideReportDto {
  @IsIn(['removed', 'warned', 'closed', 'suspend']) decision: 'removed' | 'warned' | 'closed' | 'suspend';
  @IsOptional() @IsString() @MaxLength(1000) warning?: string;
  @IsOptional() @IsString() @MaxLength(500) why?: string;
  @IsOptional() @IsBoolean() tellReporter?: boolean;
}

export class ReportMessageDto {
  @IsIn(REPORT_WHY as unknown as string[]) why: ReportWhy;
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}

/** When and where Ops meets someone who wants to be an agent. */
export class MeetDto {
  @IsISO8601({ strict: true }) at: string;
  @IsString() @Length(3, 200) place: string;
}

export class MetDto {
  /** The person and their ID are the same. */
  @IsBoolean() idMatches: boolean;
  @IsOptional() @IsString() @MaxLength(1000) note?: string;
}

/** An invite code. With an email it's for one person, and we send it. */
export class CodeDto {
  @IsOptional() @IsString() @MaxLength(120) note?: string;
  @IsOptional() @IsEmail() @MaxLength(254) email?: string;
  @IsOptional() @IsString() @MaxLength(200) areas?: string;
  @IsOptional() @IsInt() @Min(1) @Max(100) maxUses?: number;
  @IsOptional() @IsInt() @Min(1) @Max(90) days?: number;
}

export class GiveAgentDto {
  @IsUUID() agentId: string;
  /** The agent's job that ends. */
  @IsOptional() @IsUUID() replaces?: string;
}
