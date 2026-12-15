import { Body, Controller, HttpCode, Post, Req } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import type { Request } from 'express';
import { CreateSupportMessageDto } from './support.dto';
import { SupportService } from './support.service';

@ApiTags('Support')
@Controller('support')
export class SupportController {
  constructor(private readonly support: SupportService) {}

  @Post('messages')
  @AllowAnonymous()
  @HttpCode(201)
  @ApiOperation({ summary: 'Send a message from the Contact us page' })
  create(@Body() dto: CreateSupportMessageDto, @Req() req: Request & { user?: { id?: string } }) {
    const sender = (req.headers['x-forwarded-for'] as string | undefined)?.split(',')[0]?.trim() || req.ip || dto.email;
    return this.support.create(dto, sender, req.user?.id);
  }
}
