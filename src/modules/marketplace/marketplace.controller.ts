import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { AllowAnonymous } from '@thallesp/nestjs-better-auth';
import { Users } from '@database/entities';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { BrowseItemsDto, CreateItemDto, ReserveItemDto, UpdateItemDto } from './marketplace.dto';
import { MarketplaceService } from './marketplace.service';

const Id = () => Param('id', ParseUUIDPipe);

/** Browsing is open to everyone. Everything else needs a signed-in user of any role. */
@ApiTags('Marketplace')
@Controller('marketplace')
export class MarketplaceController {
  constructor(private market: MarketplaceService) {}

  @Get('items')
  @AllowAnonymous()
  browse(@Query() filters: BrowseItemsDto) {
    return this.market.browse(filters);
  }

  @Get('items/:id')
  @AllowAnonymous()
  item(@Id() id: string) {
    return this.market.item(id);
  }

  @Get('sellers/:id')
  @AllowAnonymous()
  seller(@Id() id: string) {
    return this.market.seller(id);
  }

  @Post('items/:id/conversation')
  message(@CurrentUser() user: Users, @Id() id: string) {
    return this.market.message(user.id, id);
  }

  @Get('saved')
  saved(@CurrentUser() user: Users) {
    return this.market.savedItems(user.id);
  }

  @Put('saved/:id')
  @HttpCode(204)
  save(@CurrentUser() user: Users, @Id() id: string) {
    return this.market.save(user.id, id);
  }

  @Delete('saved/:id')
  @HttpCode(204)
  unsave(@CurrentUser() user: Users, @Id() id: string) {
    return this.market.unsave(user.id, id);
  }

  @Get('sales')
  sales(@CurrentUser() user: Users) {
    return this.market.mySales(user.id);
  }

  @Post('sales')
  create(@CurrentUser() user: Users, @Body() dto: CreateItemDto) {
    return this.market.create(user.id, dto);
  }

  @Get('sales/:id')
  sale(@CurrentUser() user: Users, @Id() id: string) {
    return this.market.sale(user.id, id);
  }

  @Patch('sales/:id')
  update(@CurrentUser() user: Users, @Id() id: string, @Body() dto: UpdateItemDto) {
    return this.market.update(user.id, id, dto);
  }

  @Delete('sales/:id')
  @HttpCode(204)
  remove(@CurrentUser() user: Users, @Id() id: string) {
    return this.market.remove(user.id, id);
  }

  @Get('sales/:id/interested')
  interested(@CurrentUser() user: Users, @Id() id: string) {
    return this.market.interested(user.id, id);
  }

  @Post('sales/:id/reserve')
  reserve(@CurrentUser() user: Users, @Id() id: string, @Body() dto: ReserveItemDto) {
    return this.market.reserve(user.id, id, dto);
  }

  @Post('sales/:id/release')
  release(@CurrentUser() user: Users, @Id() id: string) {
    return this.market.release(user.id, id);
  }

  @Post('sales/:id/sold')
  markSold(@CurrentUser() user: Users, @Id() id: string) {
    return this.market.markSold(user.id, id);
  }
}
