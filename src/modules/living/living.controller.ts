import { Controller, Get, Param, ParseUUIDPipe } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { LivingService } from './living.service';

@Controller()
export class LivingController {
  constructor(private readonly living: LivingService) {}

  /** Light, heavy rain, water and safety. Never says who answered. */
  @Get('properties/:id/living')
  @AllowAnonymous()
  forHome(@Param('id', ParseUUIDPipe) id: string) {
    return this.living.forHome(id);
  }
}
