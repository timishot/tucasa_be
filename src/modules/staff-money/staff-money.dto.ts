import { Type } from 'class-transformer';
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min } from 'class-validator';
import { DECLINE_REASONS, REFUND_CASE_KINDS, type DeclineReason, type RefundCaseKind } from '@entities/staff/refund-case.entity';
import { LOWEST_OWN_RATE } from '@/modules/approvals/approval-rules';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class OpenRefundCaseDto {
  @IsUUID() bookingId: string;
  @IsIn(REFUND_CASE_KINDS as unknown as string[]) kind: RefundCaseKind;
  /** What the tenant told us, in their words. */
  @IsString() @Length(10, 2000) says: string;
}

export class LandlordSaysDto {
  @IsString() @Length(3, 2000) text: string;
}

export class DecideRefundDto {
  @IsIn(['full', 'part', 'decline']) outcome: 'full' | 'part' | 'decline';
  /** For a part refund: out of our fee, or out of the landlord's payout. */
  @IsOptional() @IsIn(['fee', 'rent']) from?: 'fee' | 'rent';
  @IsOptional() @Type(() => Number) @IsInt() @Min(100) amountKobo?: number;
  @IsOptional() @IsBoolean() takeDown?: boolean;
  @IsOptional() @IsIn(DECLINE_REASONS as unknown as string[]) declineReason?: DeclineReason;
  /** Sent to the tenant and landlord. */
  @IsString() @Length(3, 1000) message: string;
}

export class RefundPaymentByStaffDto {
  @IsIn(['paystack', 'manual']) method: 'paystack' | 'manual';
  @IsString() @Length(3, 500) reason: string;
  @IsOptional() @IsString() @MaxLength(120) reference?: string;
}

export class CancelBookingDto {
  @IsIn(['tenant', 'landlord', 'tucasa']) why: 'tenant' | 'landlord' | 'tucasa';
  @IsString() @Length(3, 1000) message: string;
}

export class PayoutBatchDto {
  @IsOptional() @IsString() @MaxLength(500) note?: string;
  /** Try the failed ones again too. */
  @IsOptional() @IsBoolean() withFailed?: boolean;
}

export class StartBankChangeDto {
  @IsUUID() userId: string;
  @IsString() @Length(2, 20) bankCode: string;
  @Matches(/^\d{10}$/, { message: 'An account number has 10 digits' }) accountNumber: string;
  @IsString() @Length(3, 500) why: string;
}

export class BankCodeDto {
  @Matches(/^\d{6}$/, { message: 'The code has 6 digits' }) code: string;
}

export class AskFeeChangeDto {
  /** An open area's name. Left out: everywhere. */
  @IsOptional() @IsString() @MaxLength(60) city?: string;
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(30) percent: number;
  @Matches(DAY) startsOn: string;
  @IsOptional() @Matches(DAY) endsOn?: string;
  @IsString() @Length(3, 500) why: string;
}

export class OwnRateDto {
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(LOWEST_OWN_RATE, { message: `The lowest own rate is ${LOWEST_OWN_RATE}%` }) @Max(30) percent: number;
  @IsString() @Length(3, 500) why: string;
}

export class RemoveHomeDto {
  @IsString() @Length(3, 1000) why: string;
}
