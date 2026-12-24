import { MyZones } from '@/modules/staff/me.decorator';
import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { AllowAnonymous, Roles } from '@thallesp/nestjs-better-auth';
import { Role as ROLE } from '@/common/enums/role.enum';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { DecideReviewDto, ReportReviewDto, ReviewReplyDto, StayReviewDto, VisitReviewDto } from '@/common/dto/review.dto';
import { Users } from '@database/entities';
import { ReviewReportsService } from './review-reports.service';
import { ReviewsService } from './reviews.service';
import { StaffCan, Sees } from '@/modules/staff/staff-can';

/** Anyone can rent, whatever they first signed up as. */
const RENTERS = [ROLE.TENANT, ROLE.LANDLORD, ROLE.AGENT];

@Controller()
export class ReviewsController {
  constructor(
    private readonly reviews: ReviewsService,
    private readonly reports: ReviewReportsService,
  ) {}

  @Post('reviews/visit')
  @Roles(RENTERS)
  visit(@CurrentUser() user: Users, @Body() dto: VisitReviewDto) {
    return this.reviews.reviewVisit(user, dto);
  }

  @Post('reviews/stay')
  @Roles(RENTERS)
  stay(@CurrentUser() user: Users, @Body() dto: StayReviewDto) {
    return this.reviews.reviewStay(user, dto);
  }

  /** What the signed-in person has written, and what they can review now. */
  @Get('reviews/mine')
  mine(@CurrentUser() user: Users) {
    return this.reviews.mine(user);
  }

  @Get('properties/:id/reviews')
  @AllowAnonymous()
  forHome(@Param('id', ParseUUIDPipe) id: string) {
    return this.reviews.forHome(id);
  }

  @Get('landlords/me/reviews')
  @Roles([ROLE.LANDLORD])
  forLandlord(@CurrentUser() user: Users) {
    return this.reviews.forLandlord(user);
  }

  @Patch('landlords/me/reviews/:id/reply')
  @Roles([ROLE.LANDLORD])
  reply(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReviewReplyDto) {
    return this.reviews.reply(user, id, dto.reply);
  }

  @Post('landlords/me/reviews/:id/report')
  @Roles([ROLE.LANDLORD])
  report(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: ReportReviewDto) {
    return this.reports.report(user, id, dto);
  }

  // ─── Support ─────────────────────────────────────────────

  @Get('reviews/reports')
  @Sees('reviews')
  @Roles([ROLE.ADMIN])
  reported(@MyZones() zones: string[] | null, @Query('status') status?: string) {
    return this.reports.list(status === 'closed', zones);
  }

  @Get('reviews/reports/count')
  @Sees('reviews')
  @Roles([ROLE.ADMIN])
  async waiting(@MyZones() zones: string[] | null) {
    return { waiting: (await this.reports.list(false, zones)).length };
  }

  @Get('reviews/reports/:id')
  @Sees('reviews', { item: 'review' })
  @Roles([ROLE.ADMIN])
  one(@Param('id', ParseUUIDPipe) id: string) {
    return this.reports.one(id);
  }

  @Post('reviews/reports/:id/decide')
  @StaffCan('support', { item: 'review', did: ({ name }) => `Decided a reported review of ${name}`, why: 'note' })
  @Roles([ROLE.ADMIN])
  decide(@CurrentUser() staff: Users, @Param('id', ParseUUIDPipe) id: string, @Body() dto: DecideReviewDto) {
    return this.reports.decide(staff, id, dto);
  }

  @Post('reviews/reports/:id/warn')
  @StaffCan('support', { item: 'review', did: () => 'Warned someone about their review' })
  @Roles([ROLE.ADMIN])
  warn(@Param('id', ParseUUIDPipe) id: string) {
    return this.reports.warn(id);
  }
}
