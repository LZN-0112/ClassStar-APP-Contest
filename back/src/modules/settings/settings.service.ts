import {
  Injectable,
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { PrismaService } from '@/common/database/prisma.service';
import { MinioService } from '@/common/storage/minio.service';
import { PRIVATE_MESSAGE_TYPES } from '../messages/messages.service';
import { UpdateSettingsDto, UpdateProfileDto } from './dto/settings.dto';
import { v4 as uuidv4 } from 'uuid';

@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly minioService: MinioService,
  ) {}

  async getSettings(userId: string) {
    let settings = await this.prisma.user_settings.findUnique({
      where: { user_id: userId },
    });

    if (!settings) {
      settings = await this.prisma.user_settings.create({
        data: {
          id: uuidv4(),
          user_id: userId,
          notification_settings: {},
          privacy_settings: {},
          general_settings: {},
        },
      });
    }

    return {
      id: settings.id,
      userId: settings.user_id,
      notificationSettings: settings.notification_settings as Record<string, any> || {},
      privacySettings: settings.privacy_settings as Record<string, any> || {},
      generalSettings: settings.general_settings as Record<string, any> || {},
      createdAt: settings.created_at,
      updatedAt: settings.updated_at,
    };
  }

  async updateSettings(userId: string, dto: UpdateSettingsDto) {
    const existing = await this.prisma.user_settings.findUnique({
      where: { user_id: userId },
    });

    // 子开关按对象合并，避免单开关保存时清空其他设置
    const mergeJson = (
      base: unknown,
      patch?: Record<string, any>,
    ): Record<string, any> => ({
      ...((base as Record<string, any>) || {}),
      ...(patch || {}),
    });

    const notificationSettings = mergeJson(
      existing?.notification_settings,
      dto.notificationSettings,
    );
    const privacySettings = mergeJson(existing?.privacy_settings, dto.privacySettings);
    const generalSettings = mergeJson(existing?.general_settings, dto.generalSettings);

    try {
      const settings = await this.prisma.user_settings.upsert({
        where: { user_id: userId },
        create: {
          id: uuidv4(),
          user_id: userId,
          notification_settings: notificationSettings,
          privacy_settings: privacySettings,
          general_settings: generalSettings,
        },
        update: {
          notification_settings: notificationSettings,
          privacy_settings: privacySettings,
          general_settings: generalSettings,
        },
      });

      return {
        id: settings.id,
        userId: settings.user_id,
        notificationSettings: settings.notification_settings as Record<string, any> || {},
        privacySettings: settings.privacy_settings as Record<string, any> || {},
        generalSettings: settings.general_settings as Record<string, any> || {},
        createdAt: settings.created_at,
        updatedAt: settings.updated_at,
      };
    } catch (error) {
      this.logger.error(`更新用户设置失败: ${error.message}`, error.stack);
      throw new BadRequestException(error.message || '更新失败');
    }
  }

  async getProfile(userId: string) {
    const user = await this.prisma.users.findUnique({
      where: { id: userId },
      select: {
        id: true,
        name: true,
        phone: true,
        avatar: true,
        background_image: true,
        bio: true,
        student_id: true,
        created_at: true,
      },
    });

    if (!user) {
      throw new BadRequestException('用户不存在');
    }

    return {
      id: user.id,
      name: user.name,
      phone: this.maskPhone(user.phone),
      avatar: user.avatar,
      backgroundImage: user.background_image,
      bio: user.bio,
      studentId: user.student_id,
      createdAt: user.created_at,
    };
  }

  async updateProfile(userId: string, dto: UpdateProfileDto) {
    const data: any = {};
    if (dto.name !== undefined) {
      data.name = dto.name;
    }
    if (dto.avatar !== undefined) {
      data.avatar = dto.avatar;
    }
    if (dto.backgroundImage !== undefined) {
      data.background_image = dto.backgroundImage;
    }
    if (dto.bio !== undefined) {
      data.bio = dto.bio;
    }
    if (dto.studentId !== undefined) {
      const studentId = dto.studentId.trim();
      if (!studentId) {
        throw new BadRequestException('学号不能为空');
      }
      const profile = await this.prisma.users.findUnique({
        where: { id: userId },
        select: {
          student_id: true,
          class_members: {
            select: {
              class_id: true,
              verify_status: true,
              classes: { select: { roster_imported: true } },
            },
          },
        },
      });
      if (!profile) {
        throw new BadRequestException('用户不存在');
      }
      // 已导入名单的班级以名单学号为准
      const rosterClassIds = profile.class_members
        .filter((m) => m.classes.roster_imported)
        .map((m) => m.class_id);

      if (profile.student_id !== studentId) {
        // 身份待班委核对时不允许自行改学号，避免未确认成员改号后与名单错位
        if (
          profile.class_members.some(
            (m) => m.classes.roster_imported && m.verify_status !== 'CONFIRMED',
          )
        ) {
          throw new ForbiddenException(
            '身份待班委确认，暂不能修改学号，请联系班委核对',
          );
        }
        // 学号用于名单匹配与班级内展示，不允许与其他账号（含未认领的名单占位号）重复
        const conflict = await this.prisma.users.findFirst({
          where: { student_id: studentId, NOT: { id: userId } },
          select: { id: true },
        });
        if (conflict) {
          throw new BadRequestException('该学号已被其他同学绑定，请核对后重试');
        }
        // 名单班级内只能使用名单上的学号，其余学号需由班委核对修正
        if (rosterClassIds.length > 0) {
          const inRoster = await this.prisma.users.findFirst({
            where: {
              student_id: studentId,
              class_members: { some: { class_id: { in: rosterClassIds } } },
            },
            select: { id: true },
          });
          if (!inRoster) {
            throw new BadRequestException(
              '学号与班级名单不符，请联系班委核对',
            );
          }
        }
      }
      data.student_id = studentId;
    }

    try {
      const user = await this.prisma.users.update({
        where: { id: userId },
        data,
        select: {
          id: true,
          name: true,
          phone: true,
          avatar: true,
          background_image: true,
          bio: true,
          student_id: true,
          created_at: true,
        },
      });

      return {
        id: user.id,
        name: user.name,
        phone: this.maskPhone(user.phone),
        avatar: user.avatar,
        backgroundImage: user.background_image,
        bio: user.bio,
        studentId: user.student_id,
        createdAt: user.created_at,
      };
    } catch (error) {
      this.logger.error(`更新用户资料失败: ${error.message}`, error.stack);
      throw new BadRequestException(error.message || '更新失败');
    }
  }

  /** 上传头像/背景图：图片存对象存储，资料表只保留 URL，避免大段 base64 拖慢接口 */
  async uploadProfileImage(
    userId: string,
    field: 'avatar' | 'backgroundImage',
    file: Express.Multer.File,
  ) {
    if (!file || !file.buffer) {
      throw new BadRequestException('请选择要上传的图片');
    }

    const { ext, mime } = this.validateProfileImage(file.buffer);
    const dir = field === 'avatar' ? 'user-avatars' : 'user-backgrounds';
    const objectName = `${dir}/${userId}-${Date.now()}${ext}`;
    const url = await this.minioService.uploadBuffer(objectName, file.buffer, {
      'Content-Type': mime,
    });

    await this.prisma.users.update({
      where: { id: userId },
      data: field === 'avatar' ? { avatar: url } : { background_image: url },
    });

    return field === 'avatar' ? { avatar: url } : { backgroundImage: url };
  }

  private validateProfileImage(buffer: Buffer): { ext: string; mime: string } {
    if (!buffer || buffer.length < 8) {
      throw new BadRequestException('文件内容不完整');
    }
    if (buffer.length > 5 * 1024 * 1024) {
      throw new BadRequestException('图片大小不能超过 5MB');
    }

    const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    const isPng = buffer.slice(0, 8).toString('hex') === '89504e470d0a1a0a';

    if (isJpeg) return { ext: '.jpg', mime: 'image/jpeg' };
    if (isPng) return { ext: '.png', mime: 'image/png' };
    throw new BadRequestException('仅支持 jpg/png 格式的图片');
  }

  async getRecentActivities(userId: string, classId?: string) {
    // 优先使用前端当前选中的组织，未传时回退到最近加入的组织
    const membership = classId
      ? await this.prisma.class_members.findFirst({
          where: { class_id: classId, user_id: userId },
          select: { class_id: true },
        })
      : await this.prisma.class_members.findFirst({
          where: { user_id: userId },
          select: { class_id: true },
          orderBy: { joined_at: 'desc' },
        });

    if (!membership) {
      return { list: [] };
    }

    const scopedClassId = membership.class_id;

    // 并行查询当前组织下的各类最近活动
    const [attendances, homeworks, activities, messages] = await Promise.all([
      // 最近考勤记录
      this.prisma.attendance_records.findMany({
        where: {
          student_id: userId,
          attendances: { class_id: scopedClassId },
        },
        take: 3,
        orderBy: { created_at: 'desc' },
        include: {
          attendances: { select: { title: true, start_time: true } },
        },
      }),
      // 最近作业提交
      this.prisma.homework_submissions.findMany({
        where: {
          student_id: userId,
          homeworks: { class_id: scopedClassId },
        },
        take: 3,
        orderBy: { submitted_at: 'desc' },
        include: {
          homeworks: { select: { title: true, deadline: true } },
        },
      }),
      // 最近活动报名
      this.prisma.activity_registrations.findMany({
        where: {
          student_id: userId,
          activities: { class_id: scopedClassId },
        },
        take: 3,
        orderBy: { registered_at: 'desc' },
        include: {
          activities: { select: { title: true, event_date: true } },
        },
      }),
      // 最近收到的通知：只取班级公告类，个人提醒（截止提醒、催交等）不属于班级动态，
      // 也避免把只该本人看到的私密消息暴露给其他成员
      this.prisma.messages.findMany({
        where: {
          class_id: scopedClassId,
          type: { notIn: PRIVATE_MESSAGE_TYPES },
        },
        take: 3,
        orderBy: { created_at: 'desc' },
        select: { id: true, title: true, type: true, created_at: true },
      }),
    ]);

    // 合并并格式化
    const list: Array<{
      id: string;
      type: string;
      title: string;
      time: string;
      createdAt: string;
    }> = [];

    attendances.forEach((r) => {
      list.push({
        id: r.id,
        type: 'attendance',
        title: `完成考勤：${r.attendances.title}`,
        time: this.formatRelativeTime(r.created_at),
        createdAt: r.created_at.toISOString(),
      });
    });

    homeworks.forEach((h) => {
      list.push({
        id: h.id,
        type: 'homework',
        title: `提交作业：${h.homeworks.title}`,
        time: this.formatRelativeTime(h.submitted_at),
        createdAt: h.submitted_at.toISOString(),
      });
    });

    activities.forEach((a) => {
      list.push({
        id: a.id,
        type: 'activity',
        title: `报名活动：${a.activities.title}`,
        time: this.formatRelativeTime(a.registered_at),
        createdAt: a.registered_at.toISOString(),
      });
    });

    messages.forEach((m) => {
      list.push({
        id: m.id,
        type: 'message',
        title: `班级通知：${m.title}`,
        time: this.formatRelativeTime(m.created_at),
        createdAt: m.created_at.toISOString(),
      });
    });

    // 按时间倒序排列，取前5条
    list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    return { list: list.slice(0, 5) };
  }

  private formatRelativeTime(date: Date): string {
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMin = Math.floor(diffMs / 60000);
    const diffHour = Math.floor(diffMs / 3600000);
    const diffDay = Math.floor(diffMs / 86400000);

    if (diffMin < 1) return '刚刚';
    if (diffMin < 60) return `${diffMin}分钟前`;
    if (diffHour < 24) return `${diffHour}小时前`;
    if (diffDay < 7) return `${diffDay}天前`;
    return date.toLocaleDateString('zh-CN', { month: 'short', day: 'numeric' });
  }

  private maskPhone(phone: string): string {
    return phone.replace(/(\d{3})\d{4}(\d{4})/, '$1****$2');
  }
}
