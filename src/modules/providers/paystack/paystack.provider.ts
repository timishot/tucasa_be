import { Provider } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Paystack } from '@paystack/paystack-sdk'; // Named import

export const PAYSTACK_CLIENT = Symbol('PAYSTACK_CLIENT');

export const paystackProvider: Provider = {
  provide: PAYSTACK_CLIENT,
  inject: [ConfigService],
  useFactory: (config: ConfigService) => {
    const secretKey = config.get<string>('PAYSTACK_SECRET_KEY');
    if (!secretKey) {
      throw new Error(
        'PAYSTACK_SECRET_KEY is not defined. Set it in .env before starting the app.',
      );
    }
    // Constructor expects the secret key string directly, not an object
    return new Paystack(secretKey);
  },
};
