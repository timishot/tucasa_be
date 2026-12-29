import { Body, Controller, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { Users } from '@database/entities';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AccountCodeDto, PayoutDetailsDto } from '@/common/dto/agent.dto';
import { Role } from '@/common/enums/role.enum';
import { PayoutAccountsService } from './payout-accounts.service';

@ApiTags('Payout account')
@Controller('payout-account')
@Roles([Role.LANDLORD, Role.AGENT])
export class PayoutAccountsController {
  constructor(private readonly accounts: PayoutAccountsService) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({ summary: 'Set where TuCasa pays you. Sends a code first; nothing changes until it is typed in.' })
  start(@CurrentUser() user: Users, @Body() dto: PayoutDetailsDto) {
    return this.accounts.start(user, dto);
  }

  @Post(':id/code')
  @HttpCode(200)
  again(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.accounts.again(user, id);
  }

  @Post(':id/confirm')
  @HttpCode(200)
  confirm(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AccountCodeDto) {
    return this.accounts.confirm(user, id, dto.code);
  }
}
