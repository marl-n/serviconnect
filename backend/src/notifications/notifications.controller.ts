import { Controller, Get, Post, Delete, Body, Param, UseGuards, HttpCode, HttpStatus } from '@nestjs/common';
import { IsIn, IsOptional, IsString, Matches } from 'class-validator';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { CurrentUser } from '../common/decorators/index';
import { NotificationsService } from './notifications.service';
import { PushService, EXPO_TOKEN_PATTERN } from './push.service';

class RegisterPushTokenDto {
  @IsString() @Matches(EXPO_TOKEN_PATTERN, { message: 'token must be an Expo push token' }) token: string;
  @IsOptional() @IsIn(['ios', 'android']) platform?: string;
}

class RemovePushTokenDto {
  @IsString() token: string;
}

@ApiTags('Notifications')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private notifications: NotificationsService, private push: PushService) {}

  @Post('push-token')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Register this device for phone push notifications' })
  registerPushToken(@CurrentUser() user: any, @Body() dto: RegisterPushTokenDto) {
    return this.push.register(user.sub, dto.token, dto.platform);
  }

  @Delete('push-token')
  @ApiOperation({ summary: 'Stop phone push to this device (call before logging out)' })
  removePushToken(@CurrentUser() user: any, @Body() dto: RemovePushTokenDto) {
    return this.push.unregister(user.sub, dto.token);
  }

  @Get()
  @ApiOperation({ summary: 'Latest 50 notifications for the signed-in user, plus the unread count' })
  list(@CurrentUser() user: any) {
    return this.notifications.list(user.sub);
  }

  @Get('unread-count')
  async unread(@CurrentUser() user: any) {
    return { unread: await this.notifications.unreadCount(user.sub) };
  }

  @Post('read')
  @ApiOperation({ summary: 'Mark all notifications read' })
  readAll(@CurrentUser() user: any) {
    return this.notifications.markRead(user.sub);
  }

  @Post(':id/read')
  readOne(@CurrentUser() user: any, @Param('id') id: string) {
    return this.notifications.markRead(user.sub, id);
  }
}
