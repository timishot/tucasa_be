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

  async sendOTP(phoneNumber: string) {
    if (!this.verifyServiceSid)
      throw new Error('Twilio Verify Service SID is not configured');

    return this.client.verify.v2
      .services(this.verifyServiceSid)
      .verifications.create({ to: phoneNumber, channel: 'sms' });
  }

  async verifyOTP(phoneNumber: string, code: string) {
    if (!this.verifyServiceSid)
      throw new Error('Twilio Verify Service SID is not configured');

    return this.client.verify.v2
      .services(this.verifyServiceSid)
      .verificationChecks.create({ to: phoneNumber, code });
  }
}
