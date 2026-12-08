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

import { Inject, Injectable, Logger } from '@nestjs/common';
import { PAYSTACK_CLIENT } from './paystack.provider';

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

  constructor(@Inject(PAYSTACK_CLIENT) private readonly client: any) {}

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

  async refund(transactionId: string): Promise<{ refundId: string }> {
    this.logger.log(
      `Initiating Paystack refund for transaction ${transactionId}`,
    );

    if (!transactionId) {
      throw new Error('Transaction ID is required for refund');
    }

    try {
      const response = await this.client.refund.create({
        transaction: transactionId,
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
}

