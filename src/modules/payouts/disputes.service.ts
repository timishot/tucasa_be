import { Injectable, Logger } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { Payment, PaymentDispute } from '@entities/payments';
import { Viewing } from '@entities/viewing/viewing.entity';
import { nairaFromKobo } from '@/common/utils/format';
import { MailService } from '@/modules/mail/mail.service';
import { whenInLagos } from '@/modules/notifications/notification-words';
import { tellFinance } from '@/modules/staff/tell-staff';

export interface DisputeMessage {
  id?: string | number;
  refund_amount?: string | number | null;
  status?: string | null;
  resolution?: string | null;
  dueAt?: string | null;
  transaction?: { id?: string | number; reference?: string; amount?: string | number } | null;
}

/** The only ending where TuCasa keeps the money. Anything else, or one we don't know, counts as lost. */
const WE_WON = 'declined';

/** A tenant's bank asking Paystack for a payment back. payout-holds.ts holds the payouts it paid for. */
@Injectable()
export class DisputesService {
  private readonly logger = new Logger(DisputesService.name);

  constructor(
    private readonly ds: DataSource,
    private readonly mail: MailService,
  ) {}

  async received(data: DisputeMessage, over: boolean): Promise<void> {
    const paystackId = data.id ? String(data.id) : null;
    const { payment, viewing } = await this.about(data);
    if (!paystackId || (!payment && !viewing)) return this.logger.warn(`Dispute ${paystackId} is about a payment we don't have`);

    const repo = this.ds.getRepository(PaymentDispute);
    const amount = Number(data.refund_amount ?? data.transaction?.amount ?? 0) || null;
    // Messages can come twice, or in the wrong order: the first one makes the row, and only the end closes it.
    const { raw } = await repo
      .createQueryBuilder()
      .insert()
      .values({ paystackId, paymentId: payment?.id ?? null, viewingId: viewing?.id ?? null, amountKobo: amount, dueAt: data.dueAt ? new Date(data.dueAt) : null })
      .orIgnore()
      .returning('id')
      .execute();
    const status = data.resolution === WE_WON ? 'won' : 'lost';
    const { affected } = over ? await repo.update({ paystackId, status: 'open' }, { status, resolution: data.resolution ?? null, closedAt: new Date() }) : { affected: 0 };
    if (!raw.length && !affected) return;

    const what = `${nairaFromKobo(amount ?? 0)}${viewing ? ', an inspection fee' : ''} (${payment?.reference ?? viewing?.paymentReference})`;
    const [subject, lines] = !over
      ? ['A tenant is asking their bank for a payment back', [`Their bank wants ${what} back. Payouts from it wait until this is settled.`, `Answer it on Paystack${data.dueAt ? ` by ${whenInLagos(new Date(data.dueAt))}` : ' soon'}. Don't refund the tenant as well, or they get the money twice.`]]
      : status === 'won'
        ? ['We kept a payment a tenant asked back', [`The bank decided TuCasa keeps ${what}. Payouts from it can go out again.`]]
        : ['A payment went back to the tenant', [`The bank gave ${what} back to the tenant. Payouts from it stay on hold. Don't refund it again.`]];
    if (!(over && status === 'won') && (await this.alreadyPaidOut(payment, viewing))) lines.push('Some of this money has already been paid out, so check what we need to get back.');
    void tellFinance(this.ds.manager, this.mail, subject, lines, payment ? `/payments/${payment.id}` : '/payments/payouts');
  }

  private async about(data: DisputeMessage): Promise<{ payment: Payment | null; viewing: Viewing | null }> {
    const { id, reference } = data.transaction ?? {};
    const payments = this.ds.getRepository(Payment);
    const viewings = this.ds.getRepository(Viewing);
    const payment = (reference ? await payments.findOneBy({ reference }) : null) ?? (id ? await payments.findOneBy({ paystackReference: String(id) }) : null);
    if (payment) return { payment, viewing: null };
    const viewing = (reference ? await viewings.findOneBy({ paymentReference: reference }) : null) ?? (id ? await viewings.findOneBy({ paystackTransactionId: String(id) }) : null);
    return { payment: null, viewing };
  }

  private async alreadyPaidOut(payment: Payment | null, viewing: Viewing | null): Promise<boolean> {
    const [row] = await this.ds.query(
      `SELECT EXISTS (SELECT 1 FROM "payouts" o LEFT JOIN "payment_allocations" a ON a."id" = o."allocationId"
         WHERE o."status"::text IN ('PROCESSING', 'SUCCESS') AND (a."paymentId" = $1::uuid OR o."viewingId" = $2::uuid)) AS "sent"`,
      [payment?.id ?? null, viewing?.id ?? null],
    );
    return !!row.sent;
  }
}
