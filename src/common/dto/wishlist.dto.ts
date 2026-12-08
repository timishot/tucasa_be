// common/dto/wishlist.dto.ts
import { IsUUID, IsOptional } from 'class-validator';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AddToWishlistDto {
  @ApiProperty()
  @IsUUID()
  propertyId: string;
}

export class WishlistResponseDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  userId: string;

  @ApiProperty()
  propertyId: string;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty({ required: false })
  property?: any;
}

export class WishlistCheckResponseDto {
  @ApiProperty()
  isFavorited: boolean;

  @ApiProperty({ required: false })
  wishlistId?: string;
}
