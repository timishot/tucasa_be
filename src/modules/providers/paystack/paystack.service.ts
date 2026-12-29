// // import { Inject, Injectable, Logger } from '@nestjs/common';
// // import { PAYSTACK_CLIENT } from './paystack.provider';
// //
// // export interface PaystackInitResponse {
// //   authorizationUrl: string;
// //   accessCode: string;
// //   reference: string;
// // }
// //
// // export interface PaystackVerifyResponse {
// //   status: 'success' | 'failed' | 'abandoned' | 'ongoing' | 'pending';
// //   reference: string;
// //   amountKobo: number;
// //   currency: string;
// //   paidAt: Date | null;
// //   channel: string;
// //   transactionId: string;
// //   gatewayResponse: Record<string, any>;
// // }
// //
// // @Injectable()
// // export class PaystackService {
// //   private readonly logger = new Logger(PaystackService.name);
// //
// //   constructor(@Inject(PAYSTACK_CLIENT) private readonly client: any) {}
// //
// //   async initialize(params: {
// //     email: string;
// //     amountKobo: number;
// //     currency: string;
// //     reference: string;
// //     callbackUrl: string;
// //     metadata?: Record<string, any>;
// //   }): Promise<PaystackInitResponse> {
// //     this.logger.log(
// //       `Initializing Paystack transaction ${params.reference} for ${params.amountKobo} kobo`,
// //     );
// //
// //     const response = await this.client.transaction.initialize({
// //       email: params.email,
// //       amount: params.amountKobo,
// //       currency: params.currency,
// //       reference: params.reference,
// //       callback_url: params.callbackUrl,
// //       metadata: params.metadata || {},
// //     });
// //
// //     if (!response?.status || !response?.data?.authorization_url) {
// //       this.logger.error(
// //         `Paystack initialization failed: ${JSON.stringify(response)}`,
// //       );
// //       throw new Error('Paystack initialization failed');
// //     }
// //
// //     return {
// //       authorizationUrl: response.data.authorization_url,
// //       accessCode: response.data.access_code,
// //       reference: response.data.reference,
// //     };
// //   }
// //
// //   async verify(reference: string): Promise<PaystackVerifyResponse> {
// //     this.logger.log(`Verifying Paystack transaction ${reference}`);
// //
// //     const response = await this.client.transaction.verify(reference);
// //
// //     if (!response?.status || !response?.data) {
// //       throw new Error(`Paystack verification failed for ${reference}`);
// //     }
// //
// //     const data = response.data;
// //
// //     return {
// //       status: data.status,
// //       reference: data.reference,
// //       amountKobo: Number(data.amount),
// //       currency: data.currency,
// //       paidAt: data.paid_at ? new Date(data.paid_at) : null,
// //       channel: data.channel || 'UNKNOWN',
// //       transactionId: String(data.id),
// //       gatewayResponse: data,
// //     };
// //   }
// // }
//
// import { Inject, Injectable, Logger } from '@nestjs/common';
// import { PAYSTACK_CLIENT } from './paystack.provider';
//
// export interface PaystackInitResponse {
//   authorizationUrl: string;
//   accessCode: string;
//   reference: string;
// }
//
// export interface PaystackVerifyResponse {
//   status: 'success' | 'failed' | 'abandoned' | 'ongoing' | 'pending';
//   reference: string;
//   amountKobo: number;
//   currency: string;
//   paidAt: Date | null;
//   channel: string;
//   transactionId: string;
//   gatewayResponse: Record<string, any>;
// }
//
// @Injectable()
// export class PaystackService {
//   private readonly logger = new Logger(PaystackService.name);
//
//   constructor(@Inject(PAYSTACK_CLIENT) private readonly client: any) {}
//
//   async initialize(params: {
//     email: string;
//     amountKobo: number;
//     currency: string;
//     reference: string;
//     callbackUrl: string;
//     metadata?: Record<string, any>;
//   }): Promise<PaystackInitResponse> {
//     this.logger.log(
//       `Initializing Paystack transaction ${params.reference} for ${params.amountKobo} kobo`,
//     );
//
//     const response = await this.client.transaction.initialize({
//       email: params.email,
//       amount: params.amountKobo,
//       currency: params.currency,
//       reference: params.reference,
//       callback_url: params.callbackUrl,
//       metadata: params.metadata || {},
//     });
//
//     if (!response?.status || !response?.data?.authorization_url) {
//       this.logger.error(
//         `Paystack initialization failed: ${JSON.stringify(response)}`,
//       );
//       throw new Error('Paystack initialization failed');
//     }
//
//     return {
//       authorizationUrl: response.data.authorization_url,
//       accessCode: response.data.access_code,
//       reference: response.data.reference,
//     };
//   }
//
//   async verify(reference: string): Promise<PaystackVerifyResponse> {
//     this.logger.log(`Verifying Paystack transaction ${reference}`);
//
//     if (!reference) {
//       this.logger.error('verify() called with empty reference');
//       throw new Error('Payment reference is required for verification');
//     }
//
//     try {
//       // SDK verify expects `{ reference }` as an object.
//       const response = await this.client.transaction.verify({
//         reference,
//       });
//
//       if (!response?.status || !response?.data) {
//         throw new Error(`Paystack verification failed for ${reference}`);
//       }
//
//       const data = response.data;
//
//       return {
//         status: data.status,
//         reference: data.reference,
//         amountKobo: Number(data.amount),
//         currency: data.currency,
//         paidAt: data.paid_at ? new Date(data.paid_at) : null,
//         channel: data.channel || 'UNKNOWN',
//         transactionId: String(data.id),
//         gatewayResponse: data,
//       };
//     } catch (err) {
//       this.logger.error(
//         `Paystack verify threw for ${reference}: ${err.message}`,
//         err.stack,
//       );
//       throw err;
//     }
//   }
// }

import { HttpException, HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { RequestCounts } from '@/lib/request-counts';
import { PAYSTACK_CLIENT } from './paystack.provider';

const DAY = 86_400_000;
/** The website checks an account as it's typed and again when it's saved. */
const LOOKUPS_A_DAY = 20;
/** Staff check them for other people all day. */
export const STAFF_LOOKUPS_A_DAY = 100;

export interface PaystackInitResponse {
  authorizationUrl: string;
  accessCode: string;
  reference: string;
}

export interface PaystackVerifyResponse {
  status: 'success' | 'failed' | 'abandoned' | 'ongoing' | 'pending';
  reference: string;
  amountKobo: number;
  currency: string;
  paidAt: Date | null;
  channel: string;
  transactionId: string;
  gatewayResponse: Record<string, any>;
}

@Injectable()
export class PaystackService {
  private readonly logger = new Logger(PaystackService.name);

  constructor(
    @Inject(PAYSTACK_CLIENT) private readonly client: any,
    private readonly config: ConfigService,
  ) {}

  async initialize(params: {
    email: string;
    amountKobo: number;
    currency: string;
    reference: string;
    callbackUrl: string;
    metadata?: Record<string, any>;
  }): Promise<PaystackInitResponse> {
    this.logger.log(
      `Initializing Paystack transaction ${params.reference} for ${params.amountKobo} kobo`,
    );

    if (!params.email) {
      throw new Error('Customer email is required to initialize payment');
    }
    if (!params.amountKobo || params.amountKobo <= 0) {
      throw new Error('Amount must be a positive integer in kobo');
    }
    if (!params.reference) {
      throw new Error('Payment reference is required');
    }

    try {
      const response = await this.client.transaction.initialize({
        email: params.email,
        amount: params.amountKobo,
        currency: params.currency,
        reference: params.reference,
        callback_url: params.callbackUrl,
        metadata: params.metadata || {},
      });

      if (!response?.status || !response?.data?.authorization_url) {
        this.logger.error(
          `Paystack initialization failed: ${JSON.stringify(response)}`,
        );
        throw new Error('Paystack initialization failed');
      }

      return {
        authorizationUrl: response.data.authorization_url,
        accessCode: response.data.access_code,
        reference: response.data.reference,
      };
    } catch (err) {
      this.logger.error(
        `Paystack initialize threw for ${params.reference}: ${err.message}`,
        err.stack,
      );
      throw err;
    }
  }

  /** Refund a transaction, or only `amountKobo` of it. */
  async refund(transactionId: string, amountKobo?: number): Promise<{ refundId: string }> {
    this.logger.log(
      `Initiating Paystack refund for transaction ${transactionId}`,
    );

    if (!transactionId) {
      throw new Error('Transaction ID is required for refund');
    }

    try {
      const response = await this.client.refund.create({
        transaction: transactionId,
        ...(amountKobo !== undefined && { amount: amountKobo }),
      });

      if (!response?.status || !response?.data?.id) {
        this.logger.error(
          `Paystack refund failed for ${transactionId}: ${JSON.stringify(response)}`,
        );
        throw new Error('Paystack refund failed');
      }

      return { refundId: String(response.data.id) };
    } catch (err) {
      this.logger.error(
        `Paystack refund threw for ${transactionId}: ${err.message}`,
        err.stack,
      );
      throw err;
    }
  }

  async verify(reference: string): Promise<PaystackVerifyResponse> {
    this.logger.log(`Verifying Paystack transaction ${reference}`);

    if (!reference) {
      this.logger.error('verify() called with empty reference');
      throw new Error('Payment reference is required for verification');
    }

    try {
      const response = await this.client.transaction.verify({
        reference,
      });

      if (!response?.status || !response?.data) {
        throw new Error(`Paystack verification failed for ${reference}`);
      }

      const data = response.data;

      return {
        status: data.status,
        reference: data.reference,
        amountKobo: Number(data.amount),
        currency: data.currency,
        paidAt: data.paid_at ? new Date(data.paid_at) : null,
        channel: data.channel || 'UNKNOWN',
        transactionId: String(data.id),
        gatewayResponse: data,
      };
    } catch (err) {
      this.logger.error(
        `Paystack verify threw for ${reference}: ${err.message}`,
        err.stack,
      );
      throw err;
    }
  }

  // ─── Transfers (paying landlords and agents) ───────────────────
  // The SDK's transfer typings are incomplete, so these call the REST API.

  private bankCache: { at: number; banks: PaystackBank[] } | null = null;

  private async api<T = any>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
    const base = this.config.get<string>('PAYSTACK_BASE_URL') ?? 'https://api.paystack.co';
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.config.get<string>('PAYSTACK_SECRET_KEY')}`,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const json = (await res.json().catch(() => null)) as { status?: boolean; message?: string; data?: T } | null;
    if (!res.ok || !json?.status) {
      throw new PaystackApiError(json?.message ?? `Paystack answered ${res.status}`, res.status);
    }
    return json.data as T;
  }

  /** Nigerian banks Paystack can send money to; cached for 12 hours. */
  async listBanks(): Promise<PaystackBank[]> {
    if (this.bankCache && Date.now() - this.bankCache.at < 12 * 3600_000) return this.bankCache.banks;
    const banks: PaystackBank[] = [];
    let cursor: string | null = null;
    do {
      const qs = new URLSearchParams({ country: 'nigeria', currency: 'NGN', use_cursor: 'true', perPage: '100' });
      if (cursor) qs.set('next', cursor);
      const base = this.config.get<string>('PAYSTACK_BASE_URL') ?? 'https://api.paystack.co';
      const res = await fetch(`${base}/bank?${qs}`, {
        headers: { Authorization: `Bearer ${this.config.get<string>('PAYSTACK_SECRET_KEY')}` },
      });
      const json: any = await res.json();
      if (!res.ok || !json?.status) throw new PaystackApiError(json?.message ?? 'Could not load banks', res.status);
      for (const b of json.data ?? []) {
        if (b.active !== false && b.is_deleted !== true && b.type === 'nuban') {
          banks.push({ name: b.name, code: b.code });
        }
      }
      cursor = json.meta?.next ?? null;
    } while (cursor);
    // Test keys get Paystack's test bank, which has no daily limit on account checks.
    if (this.config.get<string>('PAYSTACK_SECRET_KEY')?.startsWith('sk_test_')) {
      banks.push({ name: 'Paystack Test Bank (test mode only)', code: '001' });
    }
    const unique = [...new Map(banks.map((b) => [b.code, b])).values()].sort((a, b) => a.name.localeCompare(b.name));
    this.bankCache = { at: Date.now(), banks: unique };
    return unique;
  }

  /** The name on a bank account, as the bank has it. */
  async resolveAccount(accountNumber: string, bankCode: string): Promise<{ accountName: string }> {
    const qs = new URLSearchParams({ account_number: accountNumber, bank_code: bankCode });
    const data = await this.api<{ account_name: string }>('GET', `/bank/resolve?${qs}`);
    return { accountName: data.account_name };
  }

  private readonly lookups = new RequestCounts();

  /** Each one tells someone the name on an account, so nobody gets to go through a list of them. */
  private async countLookup(by: string, most: number) {
    const now = Date.now();
    const had = await this.lookups.get(by);
    const today = had && now - had.lastRequest < DAY ? had : { key: by, count: 0, lastRequest: now };
    if (today.count >= most) throw new HttpException("You've checked a lot of bank accounts today. Try again tomorrow.", HttpStatus.TOO_MANY_REQUESTS);
    await this.lookups.set(by, { ...today, count: today.count + 1 });
  }

  /** Check a bank account with the bank and return the details to save. `by` is whoever asked. */
  async verifyBankAccount(accountNumber: string, bankCode: string, by: string, mostADay = LOOKUPS_A_DAY) {
    await this.countLookup(by, mostADay);
    const bank = (await this.listBanks()).find((b) => b.code === bankCode);
    if (!bank) throw new PaystackApiError('Pick your bank from the list', 400);
    const { accountName } = await this.resolveAccount(accountNumber, bankCode);
    return { bankName: bank.name, bankCode, accountNumber, accountName };
  }

  /** Register a bank account as someone TuCasa can send money to. */
  async createRecipient(p: { name: string; accountNumber: string; bankCode: string }): Promise<string> {
    const data = await this.api<{ recipient_code: string }>('POST', '/transferrecipient', {
      type: 'nuban',
      name: p.name,
      account_number: p.accountNumber,
      bank_code: p.bankCode,
      currency: 'NGN',
    });
    return data.recipient_code;
  }

  /** Send money from the TuCasa Paystack balance. */
  async initiateTransfer(p: {
    amountKobo: number;
    recipientCode: string;
    reference: string;
    reason: string;
  }): Promise<{ transferCode: string; status: PaystackTransferStatus }> {
    const data = await this.api<{ transfer_code: string; status: PaystackTransferStatus }>('POST', '/transfer', {
      source: 'balance',
      amount: p.amountKobo,
      recipient: p.recipientCode,
      reference: p.reference,
      reason: p.reason.slice(0, 100),
      currency: 'NGN',
    });
    return { transferCode: data.transfer_code, status: data.status };
  }

  /** Where a transfer stands; null if Paystack has no transfer with that reference. */
  async verifyTransfer(reference: string): Promise<{ status: PaystackTransferStatus; transferCode: string; reason?: string } | null> {
    try {
      const data = await this.api<{ status: PaystackTransferStatus; transfer_code: string; reason?: string; failures?: any }>(
        'GET',
        `/transfer/verify/${encodeURIComponent(reference)}`,
      );
      return { status: data.status, transferCode: data.transfer_code, reason: data.failures?.message ?? undefined };
    } catch (err) {
      if (err instanceof PaystackApiError && (err.httpStatus === 404 || err.httpStatus === 400)) return null;
      throw err;
    }
  }
}

export interface PaystackBank {
  name: string;
  code: string;
}

export type PaystackTransferStatus = 'pending' | 'success' | 'failed' | 'reversed' | 'otp' | 'received' | 'abandoned' | 'blocked' | 'rejected';

/** Paystack answered and said no (as opposed to the network failing). */
export class PaystackApiError extends Error {
  constructor(
    message: string,
    readonly httpStatus: number,
  ) {
    super(message);
  }
}
