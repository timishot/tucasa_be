import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { ListNotificationsDto } from '@/common/dto/notification.dto';
import { Users } from '@/database/entities';
import { NotificationsService } from './notifications.service';

/** Everyone sees and changes only their own. */
@ApiTags('Notifications')
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'My notifications, newest first' })
  list(@CurrentUser() user: Users, @Query() { page = 1, limit = 20 }: ListNotificationsDto) {
    return this.notifications.list(user.id, page, limit);
  }

  @Get('unread')
  @ApiOperation({ summary: 'How many I have not read' })
  async unread(@CurrentUser() user: Users) {
    return { count: await this.notifications.unread(user.id) };
  }

  @Post('read')
  @HttpCode(204)
  @ApiOperation({ summary: 'Mark them all as read' })
  readAll(@CurrentUser() user: Users) {
    return this.notifications.markAllRead(user.id);
  }

  @Post(':id/read')
  @HttpCode(204)
  read(@CurrentUser() user: Users, @Param('id', ParseUUIDPipe) id: string) {
    return this.notifications.markRead(user.id, id);
  }
}
