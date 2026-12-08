import {
  Controller,
  Post,
  Req,
  Headers,
  HttpCode,
  Logger,
  BadRequestException,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { PaystackWebhookService } from './paystack-webhook.service';

// Paystack calls this without a user session; the HMAC signature check below
// is what authenticates the request.
@AllowAnonymous()
@Controller('payments/webhooks')
export class PaystackWebhookController {
  private readonly logger = new Logger(PaystackWebhookController.name);

  constructor(private readonly webhookService: PaystackWebhookService) {}

  @Post('paystack')
  @HttpCode(200)
  async handlePaystack(
    @Req() req: RawBodyRequest<Request>,
    @Headers('x-paystack-signature') signature: string,
  ) {
    const rawBody = req.rawBody;
    if (!rawBody) {
      this.logger.error('No raw body — check bodyParser: true in main.ts');
      throw new BadRequestException('Webhook body missing');
    }

    if (!signature) {
      this.logger.warn('Webhook received without signature header');
      throw new BadRequestException('Missing signature');
    }

    const isValid = this.webhookService.verifySignature(rawBody, signature);
    if (!isValid) {
      this.logger.warn('Webhook received with invalid signature');
      throw new BadRequestException('Invalid signature');
    }

    let payload: any;
    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      throw new BadRequestException('Invalid JSON body');
    }

    // Processed before responding: if it fails with a transient error the
    // service rethrows, Nest answers 5xx, and Paystack retries the event.
    await this.webhookService.processEvent(payload, signature);

    return { received: true };
  }
}
