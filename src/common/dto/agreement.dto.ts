import { Transform, Type } from 'class-transformer';
import { Equals, IsInt, IsNotEmpty, IsString, MaxLength, ValidateNested } from 'class-validator';
import type { AgreementWording } from '@entities/agreement/agreement-version.entity';

const Trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));
const Wording = () => (target: object, key: string) => {
  Trim()(target, key);
  IsString()(target, key);
  IsNotEmpty({ message: 'Every part needs wording' })(target, key);
  MaxLength(5000)(target, key);
};

class WordingDto implements AgreementWording {
  @Wording() home: string;
  @Wording() dates: string;
  @Wording() money: string;
  @Wording() caution: string;
  @Wording() repairs: string;
  @Wording() rules: string;
  @Wording() visits: string;
  @Wording() leaving: string;
  @Wording() cancelling: string;
}

export class PublishWordingDto {
  /** The version it replaces, so two people can't publish over each other. */
  @IsInt()
  after: number;

  @Trim()
  @IsString()
  @IsNotEmpty({ message: 'Say what changed' })
  @MaxLength(2000)
  changes: string;

  @ValidateNested()
  @Type(() => WordingDto)
  wording: WordingDto;

  @Equals(true, { message: 'A lawyer has to check the wording first' })
  lawyerChecked: boolean;
}

export class AcceptWordingDto {
  /** The version they read. */
  @IsInt()
  version: number;
}
