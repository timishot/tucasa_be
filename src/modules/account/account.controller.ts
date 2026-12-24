import { Body, Controller, Delete, Get, HttpCode } from '@nestjs/common';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { Equals } from 'class-validator';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { TwilioService } from '@/modules/twilio/twilio.service';
import { Users } from '@database/entities';
import { AccountService } from './account.service';

class DeleteAccountDto {
  @Equals('DELETE', { message: 'Type DELETE to confirm.' })
  confirm: string;
}

@Controller('account')
export class AccountController {
  constructor(
    private readonly accounts: AccountService,
    private readonly sms: TwilioService,
  ) {}

  /** Where login codes go: by SMS once TuCasa has a number to text from, by email until then. */
  @Get('two-step')
  @AllowAnonymous()
  twoStep() {
    return { by: this.sms.canText ? 'sms' : 'email' };
  }

  @Get('deletion')
  async deletion(@CurrentUser() user: Users) {
    return { blockedBy: await this.accounts.blockedBy(user) };
  }

  @Delete()
  @HttpCode(204)
  remove(@CurrentUser() user: Users, @Body() _: DeleteAccountDto) {
    return this.accounts.delete(user);
  }
}
