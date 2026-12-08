// modules/wishlist/wishlist.module.ts
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { WishlistController } from './wishlist.controller';
import { WishlistService } from './wishlist.service';
import { Wishlist } from '@entities/wishlist/wishlist.entity';
import { Property } from '@entities/property/property.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Wishlist, Property])],
  controllers: [WishlistController],
  providers: [WishlistService],
  exports: [WishlistService],
})
export class WishlistModule {}
