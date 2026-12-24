import { Body, Controller, Get, HttpCode, Param, ParseIntPipe, ParseUUIDPipe, Post, Put, StreamableFile } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AcceptWordingDto, PublishWordingDto } from '@/common/dto/agreement.dto';
import { Role as ROLE } from '@/common/enums/role.enum';
import { Users } from '@/database/entities';
import { AgreementsService } from './agreements.service';
import { WordingService } from './wording.service';
import { StaffCan, Sees } from '@/modules/staff/staff-can';

@ApiTags('Agreements')
@Controller('agreements')
export class AgreementsController {
  constructor(
    private readonly agreements: AgreementsService,
    private readonly wording: WordingService,
  ) {}

  @Get('standard')
  @Roles([ROLE.LANDLORD])
  @ApiOperation({ summary: 'The wording in use now, and whether I have agreed to it' })
  standard(@CurrentUser() user: Users) {
    return this.wording.forLandlord(user);
  }

  @Post('standard/agree')
  @HttpCode(200)
  @Roles([ROLE.LANDLORD])
  accept(@CurrentUser() user: Users, @Body() dto: AcceptWordingDto) {
    return this.wording.accept(user, dto.version);
  }

  @Get('waiting/:propertyId')
  @Roles([ROLE.AGENT])
  @ApiOperation({ summary: 'A landlord who has to agree before their agent can say yes. Asks them the first time' })
  waiting(@CurrentUser() user: Users, @Param('propertyId', ParseUUIDPipe) id: string) {
    return this.wording.waiting(user, id);
  }

  @Post('waiting/:propertyId/remind')
  @HttpCode(200)
  @Roles([ROLE.AGENT])
  remind(@CurrentUser() user: Users, @Param('propertyId', ParseUUIDPipe) id: string) {
    return this.wording.remind(user, id);
  }

  @Get('wording')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Every version, who agreed to the one in use, and the bookings on each' })
  versions() {
    return this.wording.forStaff();
  }

  @Post('wording')
  @StaffCan('settings', { item: 'setting', did: () => 'Published new agreement wording' })
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Publish new wording. Every landlord is asked to agree again' })
  publish(@CurrentUser() user: Users, @Body() dto: PublishWordingDto) {
    return this.wording.publish(user, dto);
  }

  @Get('wording/:version')
  @Roles([ROLE.ADMIN, ROLE.AGENT])
  read(@Param('version', ParseIntPipe) version: number) {
    return this.wording.read(version);
  }

  @Get(':bookingId')
  @Sees('bookings', { item: 'booking', param: 'bookingId' })
  open(@CurrentUser() user: Users, @Param('bookingId', ParseUUIDPipe) id: string) {
    return this.agreements.open(user, id);
  }

  @Put(':bookingId/agree')
  @Roles([ROLE.TENANT])
  @ApiOperation({ summary: 'The tenant ticked "I agree". They pay next' })
  agree(@CurrentUser() user: Users, @Param('bookingId', ParseUUIDPipe) id: string) {
    return this.agreements.agree(user, id);
  }

  @Get(':bookingId/pdf')
  @Sees('bookings', { item: 'booking', param: 'bookingId' })
  async pdf(@CurrentUser() user: Users, @Param('bookingId', ParseUUIDPipe) id: string) {
    const { name, file } = await this.agreements.pdf(user, id);
    return new StreamableFile(file, { type: 'application/pdf', disposition: `attachment; filename="${name}"` });
  }
}
