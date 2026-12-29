import { AccountCodeDto } from '@/common/dto/agent.dto';
import { AnyStaff, Sees } from '@/modules/staff/staff-can';
import { BadRequestException, Body, Controller, Delete, Get, Header, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FileFieldsInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { AllowAnonymous, Roles } from '@thallesp/nestjs-better-auth';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AnswerAddressDto, AnswerPinDto, SeenPhotosDto, AskForChangesDto, BookForHomeDto, CallOffVisitDto, DayOffDto, MissedSiteVisitDto, PlaceVisitDto, RecordVisitDto, TurnDownHomeDto, VisitBankDto, VisitIdDto, WeeklyTimesDto } from '@/common/dto/site-visit.dto';
import { Role } from '@/common/enums/role.enum';
import { MAX_ID_FILE_BYTES, type UploadedDocument } from '@/common/utils/file-type';
import { Users } from '@database/entities';
import { ListingVisitService } from './listing-visit.service';
import { HomeReviewService } from './home-review.service';
import { MAX_VISIT_PHOTOS, VisitDeskService } from './visit-desk.service';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** What each role may do, and in which zones, is decided in the services. */
@ApiTags('Staff visits')
/** The services check the power and zone and write the log themselves. */
@AnyStaff()
@Controller('staff')
@Roles([Role.ADMIN])
export class VisitDeskController {
  constructor(
    private readonly desk: VisitDeskService,
    private readonly review: HomeReviewService,
    private readonly listings: ListingVisitService,
  ) {}

  // ─── Visits ──────────────────────────────────────────────

  @Get('visits/mine')
  @ApiOperation({ summary: "The visits I'm going on" })
  mine(@CurrentUser() user: Users) {
    return this.desk.mine(user);
  }

  @Get('visits/desk')
  @ApiOperation({ summary: 'Visits a lead has to sort out' })
  queue(@CurrentUser() user: Users) {
    return this.desk.desk(user);
  }

  @Get('visits')
  @Sees('visits')
  @ApiOperation({ summary: 'Every visit in my zones between two days' })
  between(@CurrentUser() user: Users, @Query('from') from: string, @Query('to') to: string) {
    if (!DAY.test(from ?? '') || !DAY.test(to ?? '')) throw new BadRequestException('Pick a first and a last day');
    return this.desk.between(user, from, to);
  }

  @Post('visits')
  bookFor(@CurrentUser() user: Users, @Body() dto: BookForHomeDto) {
    return this.desk.bookFor(user, dto);
  }

  @Get('visits/options')
  @ApiOperation({ summary: 'Days, times and people for a home with no visit yet' })
  optionsFor(@CurrentUser() user: Users, @Query('propertyId', ParseUUIDPipe) propertyId: string) {
    return this.desk.options(user, { propertyId });
  }

  @Get('visits/feed/:token.ics')
  @AllowAnonymous()
  @Header('Content-Type', 'text/calendar; charset=utf-8')
  @Header('Cache-Control', 'private, max-age=900')
  feed(@Param('token') token: string) {
    return this.desk.feed(token);
  }

  @Get('visits/:id')
  one(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.desk.one(user, id);
  }

  @Get('visits/:id/options')
  options(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) visitId: string) {
    return this.desk.options(user, { visitId });
  }

  @Post('visits/:id/place')
  @HttpCode(200)
  @ApiOperation({ summary: 'Set the time and who goes' })
  place(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: PlaceVisitDto) {
    return this.desk.place(user, id, dto);
  }

  @Post('visits/:id/cancel')
  @HttpCode(200)
  cancel(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CallOffVisitDto) {
    return this.desk.cancel(user, id, dto.why);
  }

  @Post('visits/:id/got-it')
  @HttpCode(200)
  gotIt(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.desk.gotIt(user, id);
  }

  @Post('visits/:id/confirm')
  @HttpCode(200)
  confirm(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.desk.confirmFor(user, id);
  }

  @Post('visits/:id/set-off')
  @HttpCode(200)
  setOff(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.desk.setOff(user, id);
  }

  @Post('visits/:id/start')
  @HttpCode(200)
  start(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.desk.start(user, id);
  }

  @Post('visits/:id/missed')
  @HttpCode(200)
  missed(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: MissedSiteVisitDto) {
    return this.desk.missed(user, id, dto);
  }

  @Post('visits/:id/record')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FilesInterceptor('photos', MAX_VISIT_PHOTOS, { limits: { fileSize: MAX_ID_FILE_BYTES } }))
  record(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RecordVisitDto, @UploadedFiles() photos?: UploadedDocument[]) {
    return this.desk.record(user, id, dto, photos);
  }

  // ─── Filling in a home with its landlord ─────────────────

  @Get('visits/:id/listing')
  listing(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.listings.view(user, id);
  }

  @Post('visits/:id/listing/identity')
  @HttpCode(200)
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileFieldsInterceptor([{ name: 'document', maxCount: 1 }, { name: 'person', maxCount: 1 }], { limits: { fileSize: MAX_ID_FILE_BYTES } }))
  listingId(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VisitIdDto, @UploadedFiles() files: { document?: UploadedDocument[]; person?: UploadedDocument[] } = {}) {
    return this.listings.identity(user, id, dto, files.document?.[0], files.person?.[0]);
  }

  @Post('visits/:id/listing/bank')
  @HttpCode(200)
  listingBank(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: VisitBankDto) {
    return this.listings.bank(user, id, dto);
  }

  @Post('visits/:id/listing/bank/code')
  @HttpCode(200)
  listingBankCode(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.listings.bankCode(user, id);
  }

  @Post('visits/:id/listing/bank/confirm')
  @HttpCode(200)
  listingBankConfirm(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AccountCodeDto) {
    return this.listings.bankConfirm(user, id, dto.code);
  }

  @Post('visits/:id/listing/send')
  @HttpCode(200)
  listingSend(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.listings.send(user, id);
  }

  @Get('homes/:id/yes')
  forYes(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.listings.forYes(user, id);
  }

  @Post('homes/:id/yes/again')
  @HttpCode(200)
  yesAgain(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.listings.again(user, id);
  }

  @Post('homes/:id/yes/call')
  @HttpCode(200)
  yesOnCall(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.listings.onCall(user, id);
  }

  @Post('homes/:id/id-link')
  @HttpCode(200)
  idLink(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.listings.idLink(user, id);
  }

  // ─── Times ───────────────────────────────────────────────

  @Get('visit-times/mine')
  myTimes(@CurrentUser() user: Users) {
    return this.desk.myTimes(user);
  }

  @Get('visit-times')
  team(@CurrentUser() user: Users) {
    return this.desk.team(user);
  }

  @Post('visit-times/calendar')
  @ApiOperation({ summary: 'Make a secret calendar address my own calendar can follow' })
  connect(@CurrentUser() user: Users) {
    return this.desk.connect(user);
  }

  @Delete('visit-times/calendar')
  disconnect(@CurrentUser() user: Users) {
    return this.desk.disconnect(user);
  }

  @Post('visit-times/days-off')
  addDayOff(@CurrentUser() user: Users, @Body() dto: DayOffDto) {
    return this.desk.addDayOff(user, dto);
  }

  @Delete('visit-times/days-off/:id')
  removeDayOff(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.desk.removeDayOff(user, id);
  }

  @Put('visit-times/:userId')
  saveTimes(@CurrentUser() user: Users, @Param('userId', ParseUUIDPipe) id: string, @Body() dto: WeeklyTimesDto) {
    return this.desk.saveTimes(user, id, dto.weeklyTimes);
  }

  // ─── Deciding on a home ──────────────────────────────────

  @Get('homes')
  @Sees('properties')
  @ApiOperation({ summary: 'Homes waiting for TuCasa in my zones' })
  waiting(@CurrentUser() user: Users) {
    return this.review.waiting(user);
  }

  @Get('homes/moved-pins')
  @ApiOperation({ summary: 'Live homes whose landlord moved the gate' })
  movedPins(@CurrentUser() user: Users) {
    return this.review.movedPins(user);
  }

  @Post('homes/:id/pin')
  @HttpCode(200)
  answerPin(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AnswerPinDto) {
    return this.review.answerPin(user, id, dto.yes);
  }

  @Get('homes/changed')
  @ApiOperation({ summary: 'Checked homes with a new address or new photos' })
  changedHomes(@CurrentUser() user: Users) {
    return this.review.changedHomes(user);
  }

  @Post('homes/:id/address')
  @HttpCode(200)
  answerAddress(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AnswerAddressDto) {
    return this.review.answerAddress(user, id, dto);
  }

  @Post('homes/:id/photos-seen')
  @HttpCode(200)
  photosSeen(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SeenPhotosDto) {
    return this.review.photosSeen(user, id, dto.at);
  }

  @Get('homes/:id')
  @Sees('properties')
  home(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.review.one(user, id);
  }

  @Post('homes/:id/approve')
  @HttpCode(200)
  approve(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.review.approve(user, id);
  }

  @Post('homes/:id/changes')
  @HttpCode(200)
  changes(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: AskForChangesDto) {
    return this.review.askForChanges(user, id, dto);
  }

  @Post('homes/:id/turn-down')
  @HttpCode(200)
  turnDown(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: TurnDownHomeDto) {
    return this.review.turnDown(user, id, dto);
  }
}
