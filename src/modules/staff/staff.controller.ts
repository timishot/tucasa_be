import { AnyStaff } from '@/modules/staff/staff-can';
import { Controller, Get } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Role } from '@/common/enums/role.enum';
import { Users } from '@database/entities';
import { StaffService } from './staff.service';

@ApiTags('Staff')
@AnyStaff()
@Controller('staff')
@Roles([Role.ADMIN])
export class StaffController {
  constructor(private readonly staff: StaffService) {}

  @Get('me')
  @AnyStaff({ beforeTwoStep: true })
  @ApiOperation({ summary: 'My role, what I can do and the zones I cover' })
  me(@CurrentUser() user: Users) {
    return this.staff.view(user);
  }
}
