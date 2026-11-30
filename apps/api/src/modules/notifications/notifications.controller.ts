import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiNotFoundResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { AppNotification, PaginatedResponse, UnreadCount } from '@nestjs-template/types';
import { ApiPaginatedResponse } from '../../common/dto/paginated-response.dto';
import { BEARER_AUTH } from '../../swagger/swagger.setup';
import type { AuthUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import {
  NotificationDto,
  NotificationQueryDto,
  RegisterDeviceDto,
  RemoveDeviceDto,
  SendNotificationDto,
  UnreadCountDto,
} from './dto/notification.dto';
import { NotificationsService } from './notifications.service';

@ApiTags('notifications')
@ApiBearerAuth(BEARER_AUTH)
@Controller()
export class NotificationsController {
  constructor(private readonly notificationsService: NotificationsService) {}

  @Get()
  @ApiOperation({ summary: 'My notifications, newest first (unread=true for unread only)' })
  @ApiPaginatedResponse(NotificationDto)
  list(@CurrentUser() user: AuthUser, @Query() query: NotificationQueryDto): Promise<PaginatedResponse<AppNotification>> {
    return this.notificationsService.list(user.id, query);
  }

  @Get('unread-count')
  @ApiOperation({ summary: 'Number of unread notifications (badge)' })
  @ApiOkResponse({ type: UnreadCountDto })
  unreadCount(@CurrentUser() user: AuthUser): Promise<UnreadCount> {
    return this.notificationsService.unreadCount(user.id);
  }

  @Post('read-all')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Mark every notification as read' })
  @ApiOkResponse({ type: UnreadCountDto })
  readAll(@CurrentUser() user: AuthUser): Promise<UnreadCount> {
    return this.notificationsService.markAllRead(user.id);
  }

  @Post('devices')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Register this device for push (FCM token); call after sign-in and on token refresh' })
  @ApiNoContentResponse()
  registerDevice(@CurrentUser() user: AuthUser, @Body() dto: RegisterDeviceDto): Promise<void> {
    return this.notificationsService.registerDevice(user.id, dto.token, dto.platform);
  }

  @Delete('devices')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Stop push to this device (call before sign-out)' })
  @ApiNoContentResponse()
  removeDevice(@CurrentUser() user: AuthUser, @Body() dto: RemoveDeviceDto): Promise<void> {
    return this.notificationsService.removeDevice(user.id, dto.token);
  }

  @Post('send')
  @Roles('ADMIN')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Admin: send a message to users (or every active student)' })
  send(@Body() dto: SendNotificationDto): Promise<{ sent: number }> {
    return this.notificationsService.sendFromAdmin(dto);
  }

  @Patch(':id/read')
  @ApiOperation({ summary: 'Mark one notification as read' })
  @ApiOkResponse({ type: NotificationDto })
  @ApiNotFoundResponse()
  markRead(@CurrentUser() user: AuthUser, @Param('id', ParseUUIDPipe) id: string): Promise<AppNotification> {
    return this.notificationsService.markRead(user.id, id);
  }
}
