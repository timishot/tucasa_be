import { Body, Controller, ForbiddenException, Header, HttpCode, Post, Req } from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import type { Request } from 'express';
import { twiml, validateRequest } from 'twilio';
import { ListingVisitService } from './listing-visit.service';

/** Texts people send back to our number. Set this address in Twilio, and as TWILIO_TEXTS_URL here. */
@ApiExcludeController()
@Controller('texts')
export class TextsController {
  constructor(private readonly listings: ListingVisitService) {}

  @Post('incoming')
  @HttpCode(200)
  @AllowAnonymous()
  @Header('Content-Type', 'text/xml')
  async incoming(@Req() req: Request, @Body() body: Record<string, string>) {
    const { TWILIO_AUTH_TOKEN: token, TWILIO_TEXTS_URL: url } = process.env;
    // Anyone could post here, so only what Twilio signed counts.
    if (!token || !url || !validateRequest(token, String(req.headers['x-twilio-signature'] ?? ''), url, body)) throw new ForbiddenException();
    const answer = await this.listings.heard(String(body.From ?? ''), String(body.Body ?? ''));
    const out = new twiml.MessagingResponse();
    if (answer) out.message(answer);
    return out.toString();
  }
}
