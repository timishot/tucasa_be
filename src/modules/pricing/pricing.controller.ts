import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AllowAnonymous, Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Users } from '@database/entities';
import { PricingSettingsDto } from '@/common/dto/finance.dto';
import { PricingService } from './pricing.service';

@ApiTags('Pricing')
@Controller('pricing')
export class PricingController {
  constructor(private readonly pricing: PricingService) {}

  @Get()
  @AllowAnonymous()
  @ApiOperation({ summary: "TuCasa's service fee, for showing prices" })
  get() {
    return this.pricing.publicView();
  }
}

@ApiTags('Admin pricing')
@Controller('admin/pricing')
@Roles([ROLE.ADMIN])
export class AdminPricingController {
  constructor(private readonly pricing: PricingService) {}

  @Get()
  @ApiOperation({ summary: 'Price settings, with who changed them last (Admin only)' })
  get() {
    return this.pricing.adminView();
  }

  @Put()
  @ApiOperation({ summary: "Change TuCasa's service fee (Admin only)" })
  update(@Body() dto: PricingSettingsDto, @CurrentUser() user: Users) {
    return this.pricing.update(user.id, dto);
  }
}
