import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  ParseIntPipe,
  DefaultValuePipe,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiBearerAuth } from '@nestjs/swagger';
import { MessagesService } from './messages.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { AdminOrOwner } from '@/common/decorators/role-level.decorator';
import {
  CreateMessageDto,
  CreateReminderDto,
  MarkMessagesReadDto,
} from './dto/messages.dto';

@ApiTags('通知消息')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@Controller('classes/:classId/messages')
export class MessagesController {
  constructor(private readonly messagesService: MessagesService) {}

  @Post()
  @AdminOrOwner()
  @ApiOperation({ summary: '发布通知' })
  create(
    @Param('classId') classId: string,
    @Body() dto: CreateMessageDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.messagesService.create(classId, dto, userId);
  }

  @Get()
  @ApiOperation({ summary: '通知列表' })
  findAll(
    @Param('classId') classId: string,
    @CurrentUser('userId') userId: string,
    @Query('type') type?: string,
    @Query('page', new DefaultValuePipe(1), ParseIntPipe) page?: number,
    @Query('pageSize', new DefaultValuePipe(20), ParseIntPipe) pageSize?: number,
    @Query('excludeScheduled') excludeScheduled?: string,
  ) {
    return this.messagesService.findAll(classId, userId, {
      type,
      page,
      pageSize,
      excludeScheduled: excludeScheduled === '1' || excludeScheduled === 'true',
    });
  }

  @Get('unread-count')
  @ApiOperation({ summary: '未读消息数（按通知/互动分组）' })
  getUnreadCount(
    @Param('classId') classId: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.messagesService.getUnreadCount(classId, userId);
  }

  @Get(':id')
  @ApiOperation({ summary: '通知详情' })
  findOne(
    @Param('classId') classId: string,
    @Param('id') id: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.messagesService.findOne(classId, id, userId);
  }

  @Post('read-batch')
  @ApiOperation({ summary: '批量标记通知已读（列表浏览即已读）' })
  markManyAsRead(
    @Param('classId') classId: string,
    @Body() dto: MarkMessagesReadDto,
    @CurrentUser('userId') userId: string,
  ) {
    return this.messagesService.markManyAsRead(classId, dto.ids, userId);
  }

  @Post(':id/read')
  @ApiOperation({ summary: '标记通知已读' })
  markAsRead(
    @Param('classId') classId: string,
    @Param('id') id: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.messagesService.markAsRead(classId, id, userId);
  }

  @Post(':id/ack')
  @ApiOperation({ summary: '签收通知' })
  ack(
    @Param('classId') classId: string,
    @Param('id') id: string,
    @CurrentUser('userId') userId: string,
  ) {
    return this.messagesService.ack(classId, id, userId);
  }

  @Get(':id/acks')
  @AdminOrOwner()
  @ApiOperation({ summary: '签收统计与未签收名单' })
  getAcks(@Param('classId') classId: string, @Param('id') id: string) {
    return this.messagesService.getAcks(classId, id);
  }

  @Post(':id/remind')
  @AdminOrOwner()
  @ApiOperation({ summary: '再次提醒未签收成员' })
  remind(
    @Param('classId') classId: string,
    @Param('id') id: string,
    @Body() dto: CreateReminderDto,
  ) {
    return this.messagesService.remind(classId, id, dto);
  }

  @Get(':id/export-acks')
  @AdminOrOwner()
  @ApiOperation({ summary: '导出未签收名单' })
  exportAcks(@Param('classId') classId: string, @Param('id') id: string) {
    return this.messagesService.exportAcks(classId, id);
  }

  @Delete(':id')
  @AdminOrOwner()
  @ApiOperation({ summary: '删除通知（仅限手动发布的消息）' })
  remove(@Param('classId') classId: string, @Param('id') id: string) {
    return this.messagesService.remove(classId, id);
  }
}
