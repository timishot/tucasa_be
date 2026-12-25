import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { LIGHT, NO_RAIN_YET, RAIN, SAFE, WATER } from '@/modules/living/living-rules';
import { REPORT_DECISIONS, REPORT_REASONS, type ReportDecision, type ReportReason } from '@entities/review/review-report.entity';

const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

function Stars(what: string): PropertyDecorator {
  const message = `Rate ${what} from 1 to 5.`;
  return (target, key) => {
    IsInt({ message })(target, key);
    Min(1, { message })(target, key);
    Max(5, { message })(target, key);
  };
}

class ReviewDto {
  @Stars('how it was overall')
  rating: number;

  @Stars('how well it matches the photos')
  accuracy: number;

  @Stars('how quickly they answered')
  responsiveness: number;

  @Trim()
  @IsString()
  @Length(10, 2000, { message: 'Write between 10 and 2,000 characters.' })
  body: string;
}

export class VisitReviewDto extends ReviewDto {
  @IsUUID()
  viewingId: string;

  @Stars('whether they came on time')
  punctuality: number;
}

export class StayReviewDto extends ReviewDto {
  @IsUUID()
  bookingId: string;

  @Stars('how quickly they fix things')
  repairs: number;

  @IsOptional()
  @IsIn(LIGHT)
  light?: string;

  @IsOptional()
  @IsIn([...RAIN, NO_RAIN_YET])
  rain?: string;

  @IsOptional()
  @IsIn(WATER)
  water?: string;

  @IsOptional()
  @IsIn(SAFE)
  safe?: string;
}

export class ReviewReplyDto {
  @Trim()
  @IsString()
  @Length(1, 1000, { message: 'Write a reply of up to 1,000 characters.' })
  reply: string;
}

export class ReportReviewDto {
  @IsIn(REPORT_REASONS, { message: "Say what's wrong with it." })
  reason: ReportReason;

  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class DecideReviewDto {
  @IsIn(REPORT_DECISIONS)
  decision: ReportDecision;

  /** The review with the personal details taken out. */
  @ValidateIf((d: DecideReviewDto) => d.decision === 'hidden')
  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Write the review without the personal details.' })
  @MaxLength(2000)
  text?: string;
}
