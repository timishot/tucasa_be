import { Injectable } from '@nestjs/common';
import { Twilio } from 'twilio';
import { ConfigService } from '@nestjs/config';

@Injectable()
export class TwilioService {
  private readonly client: Twilio;
  private readonly verifyServiceSid: string | undefined;
  constructor(private readonly configService: ConfigService) {
    this.client = new Twilio(
      this.configService.get('twilio.accountSid'),
      this.configService.get('twilio.authToken'),
    );
    this.verifyServiceSid = this.configService.get<string>(
      'TWILIO_VERIFY_SERVICE_SID',
    );
  }

  /** A new code, by text or read out on a call. */
  async sendOTP(phoneNumber: string, channel: 'sms' | 'call' = 'sms') {
    if (!this.verifyServiceSid)
      throw new Error('Twilio Verify Service SID is not configured');

    return this.client.verify.v2
      .services(this.verifyServiceSid)
      .verifications.create({ to: phoneNumber, channel });
  }

  /** Plain texts need a sender: TWILIO_FROM, a number or name bought from Twilio. Codes don't. */
  get canText(): boolean {
    return !!process.env.TWILIO_FROM;
  }

  async text(to: string, body: string): Promise<void> {
    await this.client.messages.create({ to, from: process.env.TWILIO_FROM, body });
  }

  async verifyOTP(phoneNumber: string, code: string) {
    if (!this.verifyServiceSid)
      throw new Error('Twilio Verify Service SID is not configured');

    return this.client.verify.v2
      .services(this.verifyServiceSid)
      .verificationChecks.create({ to: phoneNumber, code });
  }
}
