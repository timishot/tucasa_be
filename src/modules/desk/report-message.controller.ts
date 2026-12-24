import { Body, Controller, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import type { Users } from '@database/entities';
import { ReportMessageDto } from './desk.dto';
import { HelpService } from './help.service';

@ApiTags('Chat')
@Controller('chat/messages')
export class ReportMessageController {
  constructor(private readonly help: HelpService) {}

  /** Tell TuCasa a message someone sent you is wrong. */
  @Post(':id/report')
  report(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReportMessageDto) {
    return this.help.report(user, id, dto.why, dto.note);
  }
}
