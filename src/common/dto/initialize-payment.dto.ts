import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class InitializePaymentDto {
  @ApiProperty({
    description: 'Booking ID to pay for',
    example: '123e4567-e89b-12d3-a456-426614174000',
  })
  @IsUUID()
  bookingId: string;
}
