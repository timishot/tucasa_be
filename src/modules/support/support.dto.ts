import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsEnum, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import { SupportTopic } from './support-message.entity';

export class CreateSupportMessageDto {
  @ApiProperty({ example: 'Ada Okafor' })
  @IsString()
  @Length(2, 100)
  name: string;

  @ApiProperty({ example: 'ada@example.com' })
  @IsEmail()
  @MaxLength(200)
  email: string;

  @ApiProperty({ enum: SupportTopic })
  @IsEnum(SupportTopic)
  topic: SupportTopic;

  @ApiPropertyOptional({ example: 'TC-48213' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  bookingReference?: string;

  @ApiProperty({ example: 'My payment went through but the booking still says waiting.' })
  @IsString()
  @Length(10, 4000)
  message: string;

  /** Left empty by people; bots fill it in. */
  @IsOptional()
  @IsString()
  website?: string;
}
