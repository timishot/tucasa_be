import { MyZones } from '@/modules/staff/me.decorator';
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, UploadedFiles, UseInterceptors, applyDecorators } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Roles } from '@thallesp/nestjs-better-auth';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { DecideDto, HomeCheckDto, KeepDto, LeavingDto, ReplyDto, SayWhyDto } from '@/common/dto/move-out.dto';
import { Role as ROLE } from '@/common/enums/role.enum';
import { MAX_ID_FILE_BYTES, type UploadedDocument } from '@/common/utils/file-type';
import { Users } from '@/database/entities';
import { MAX_MOVE_OUT_PHOTOS, MovingOutService } from './moving-out.service';
import { StaffCan, Sees } from '@/modules/staff/staff-can';

const WithPhotos = () =>
  applyDecorators(
    HttpCode(200),
    ApiConsumes('multipart/form-data'),
    UseInterceptors(FilesInterceptor('photos', MAX_MOVE_OUT_PHOTOS, { limits: { fileSize: MAX_ID_FILE_BYTES } })),
  );
const BookingId = () => Param('bookingId', ParseUUIDPipe);

/** Who may see or do what is decided in the service. */
@ApiTags('Moving out')
@Controller('moving-out')
export class MovingOutController {
  constructor(private readonly moving: MovingOutService) {}

  @Get()
  @ApiOperation({ summary: 'Moves I am part of' })
  list(@CurrentUser() user: Users) {
    return this.moving.list(user);
  }

  @Get('disputes')
  @Sees('caution')
  @Roles([ROLE.ADMIN])
  @ApiOperation({ summary: 'Caution fees the two sides disagree about' })
  disputes(@MyZones() zones: string[] | null) {
    return this.moving.disputes(zones);
  }

  @Get(':bookingId')
  @Sees('caution', { item: 'booking', param: 'bookingId' })
  open(@CurrentUser() user: Users, @BookingId() id: string) {
    return this.moving.open(user, id);
  }

  @Post(':bookingId/leave')
  @HttpCode(200)
  leave(@CurrentUser() user: Users, @BookingId() id: string, @Body() dto: LeavingDto) {
    return this.moving.leave(user, id, dto);
  }

  @Post(':bookingId/ask-agent')
  @HttpCode(200)
  askAgent(@CurrentUser() user: Users, @BookingId() id: string) {
    return this.moving.askAgent(user, id);
  }

  @Post(':bookingId/do-it-myself')
  @HttpCode(200)
  doItMyself(@CurrentUser() user: Users, @BookingId() id: string) {
    return this.moving.doItMyself(user, id);
  }

  @Post(':bookingId/check')
  @WithPhotos()
  @ApiOperation({ summary: 'How they left the home. For damage: what is wrong, photos, and the amount in naira' })
  check(@CurrentUser() user: Users, @BookingId() id: string, @Body() dto: HomeCheckDto, @UploadedFiles() photos?: UploadedDocument[]) {
    return this.moving.check(user, id, dto, photos);
  }

  @Post(':bookingId/keep')
  @HttpCode(200)
  @ApiOperation({ summary: 'What the landlord keeps after the agent found damage. 0 gives it all back' })
  keep(@CurrentUser() user: Users, @BookingId() id: string, @Body() dto: KeepDto) {
    return this.moving.keep(user, id, dto);
  }

  @Post(':bookingId/accept')
  @HttpCode(200)
  accept(@CurrentUser() user: Users, @BookingId() id: string) {
    return this.moving.accept(user, id);
  }

  @Post(':bookingId/disagree')
  @WithPhotos()
  disagree(@CurrentUser() user: Users, @BookingId() id: string, @Body() dto: SayWhyDto, @UploadedFiles() photos?: UploadedDocument[]) {
    return this.moving.disagree(user, id, dto, photos);
  }

  @Post(':bookingId/reply')
  @WithPhotos()
  reply(@CurrentUser() user: Users, @BookingId() id: string, @Body() dto: ReplyDto, @UploadedFiles() photos?: UploadedDocument[]) {
    return this.moving.reply(user, id, dto, photos);
  }

  @Post(':bookingId/list-again')
  @HttpCode(200)
  listAgain(@CurrentUser() user: Users, @BookingId() id: string) {
    return this.moving.listAgain(user, id);
  }

  @Post(':bookingId/decide')
  @StaffCan('support', { item: 'booking', param: 'bookingId', did: ({ name }) => `Decided the caution fee for booking ${name}`, why: 'note' })
  @HttpCode(200)
  @Roles([ROLE.ADMIN])
  decide(@CurrentUser() user: Users, @BookingId() id: string, @Body() dto: DecideDto) {
    return this.moving.decide(user, id, dto);
  }
}
