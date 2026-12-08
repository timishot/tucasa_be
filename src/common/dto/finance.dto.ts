import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Max, MaxLength, Min, MinLength } from 'class-validator';
import { PaymentStatus } from '@entities/payments/payment.entity';
import { LedgerAccountCode } from '@entities/payments/ledger-entry.entity';

class Page {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
}

export class AdminPaymentsQueryDto extends Page {
  @IsOptional() @IsEnum(PaymentStatus) status?: PaymentStatus;
  @IsOptional() @IsString() @MaxLength(100) search?: string;
}

export const PAYOUT_STAGES = ['pending', 'available', 'paid', 'recover', 'all'] as const;
export type PayoutStageFilter = (typeof PAYOUT_STAGES)[number];

export class AdminPayoutsQueryDto {
  @IsOptional() @IsIn(PAYOUT_STAGES as unknown as string[]) stage?: PayoutStageFilter;
  @IsOptional() @IsUUID() landlordId?: string;
}

export class AdminLedgerQueryDto extends Page {
  @IsOptional() @IsEnum(LedgerAccountCode) account?: LedgerAccountCode;
  @IsOptional() @IsUUID() paymentId?: string;
}

export class RecordTransferDto {
  @ApiProperty({ description: 'Bank transfer reference' })
  @IsString() @MinLength(2) @MaxLength(120)
  reference: string;
}

export class RefundPaymentDto {
  @ApiProperty({ enum: ['paystack', 'manual'] })
  @IsIn(['paystack', 'manual'])
  method: 'paystack' | 'manual';

  @ApiProperty() @IsString() @MinLength(3) @MaxLength(500)
  reason: string;

  @ApiPropertyOptional({ description: 'Transfer reference, for a refund sent outside Paystack' })
  @IsOptional() @IsString() @MaxLength(120)
  reference?: string;
}

export class PayoutSettingsDto {
  @ApiPropertyOptional({ description: 'Send ready shares by Paystack transfer every working morning' })
  @IsOptional() @IsBoolean()
  autoEnabled?: boolean;

  @ApiPropertyOptional({ description: 'Shares above this (kobo) wait for approval; null for no limit', nullable: true })
  @IsOptional() @Type(() => Number) @IsInt() @Min(0)
  approvalThresholdKobo?: number | null;
}

export class PricingSettingsDto {
  @ApiProperty({ description: "TuCasa's service fee, as a percentage of the rent", example: 10 })
  @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(50)
  serviceFeePct: number;
}
