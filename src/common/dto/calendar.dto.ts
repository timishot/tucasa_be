import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsIn } from 'class-validator';

export const NOTICE_CHOICES = [0, 7, 14, 30] as const;

export class CalendarSettingsDto {
  @ApiProperty({ enum: NOTICE_CHOICES, description: 'Days between asking and moving in' })
  @IsIn(NOTICE_CHOICES as unknown as number[])
  moveInNoticeDays: number;

  @ApiProperty({ description: 'Say yes to every request, on homes no agent looks after' })
  @IsBoolean()
  acceptsByItself: boolean;
}
