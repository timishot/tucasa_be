import { Body, Controller, Get, Param, ParseUUIDPipe, Put } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsBoolean } from 'class-validator';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users } from '@database/entities';
import { OwnTenantsService } from './own-tenants.service';

export class TenantAnswerDto {
  @IsBoolean() yes: boolean;
}

/** "Do you live here?": landlords who added the signed-in person as a tenant by email. */
@ApiTags('Tenants')
@Controller('tenant-asks')
export class TenantAsksController {
  constructor(private readonly own: OwnTenantsService) {}

  @Get()
  list(@CurrentUser() user: Users) {
    return this.own.asking(user);
  }

  @Put(':id')
  answer(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TenantAnswerDto) {
    return this.own.answer(user, id, dto.yes);
  }
}
