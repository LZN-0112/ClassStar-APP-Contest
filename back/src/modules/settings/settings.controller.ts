import {
  Controller,
  Get,
  Put,
  Post,
  Body,
  Query,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiConsumes,
} from '@nestjs/swagger';
import { FileInterceptor } from '@nestjs/platform-express';
import { SettingsService } from './settings.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { UpdateSettingsDto, UpdateProfileDto } from './dto/settings.dto';

@ApiTags('设置与个人中心')
@UseGuards(JwtAuthGuard)
@ApiBearerAuth()
@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  @ApiOperation({ summary: '获取当前用户设置' })
  getSettings(@CurrentUser('userId') userId: string) {
    return this.settingsService.getSettings(userId);
  }

  @Put()
  @ApiOperation({ summary: '更新当前用户设置' })
  updateSettings(
    @CurrentUser('userId') userId: string,
    @Body() dto: UpdateSettingsDto,
  ) {
    return this.settingsService.updateSettings(userId, dto);
  }

  @Get('profile')
  @ApiOperation({ summary: '获取当前用户资料' })
  getProfile(@CurrentUser('userId') userId: string) {
    return this.settingsService.getProfile(userId);
  }

  @Put('profile')
  @ApiOperation({ summary: '更新当前用户资料' })
  updateProfile(
    @CurrentUser('userId') userId: string,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.settingsService.updateProfile(userId, dto);
  }

  @Post('profile/avatar')
  @ApiOperation({ summary: '上传当前用户头像（存对象存储，返回 URL）' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  uploadAvatar(
    @CurrentUser('userId') userId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.settingsService.uploadProfileImage(userId, 'avatar', file);
  }

  @Post('profile/background')
  @ApiOperation({ summary: '上传当前用户背景图（存对象存储，返回 URL）' })
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 5 * 1024 * 1024 } }))
  uploadBackground(
    @CurrentUser('userId') userId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.settingsService.uploadProfileImage(userId, 'backgroundImage', file);
  }

  @Get('recent-activities')
  @ApiOperation({ summary: '获取当前用户最近足迹（考勤、作业、活动参与记录）' })
  getRecentActivities(
    @CurrentUser('userId') userId: string,
    @Query('classId') classId?: string,
  ) {
    return this.settingsService.getRecentActivities(userId, classId);
  }
}
