import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { PrismaService } from '@/common/database/prisma.service';
import { MinioService } from './minio.service';
import { isLegacyBase64Image } from '@/common/utils/media-url.util';

const MAX_LEGACY_IMAGE_BYTES = 10 * 1024 * 1024;
const MIME_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

interface ParsedDataUrl {
  mime: string;
  ext: string;
  buffer: Buffer;
}

function parseDataUrl(value: string): ParsedDataUrl | null {
  const match = /^data:(image\/[a-z0-9.+-]+);base64,([\s\S]+)$/i.exec(value);
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const ext = MIME_EXT[mime];
  if (!ext) return null;
  const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
  if (!buffer.length || buffer.length > MAX_LEGACY_IMAGE_BYTES) return null;
  return { mime, ext, buffer };
}

/**
 * 将历史遗留的 base64 头像/背景图迁移为文件 URL：
 * 启动时自动执行一次，幂等；失败只记录日志不影响服务启动，下次重启会重试。
 */
@Injectable()
export class LegacyMediaMigrationService implements OnApplicationBootstrap {
  private readonly logger = new Logger(LegacyMediaMigrationService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly minioService: MinioService,
  ) {}

  onApplicationBootstrap() {
    void this.migrateAll().catch((error) => {
      this.logger.warn(`存量图片迁移任务异常：${(error as Error).message}`);
    });
  }

  async migrateAll(): Promise<{ migrated: number; failed: number }> {
    const users = await this.prisma.users.findMany({
      where: {
        OR: [
          { avatar: { startsWith: 'data:image/' } },
          { background_image: { startsWith: 'data:image/' } },
        ],
      },
      select: { id: true, avatar: true, background_image: true },
    });

    let migrated = 0;
    let failed = 0;
    for (const user of users) {
      const update: { avatar?: string; background_image?: string } = {};

      if (isLegacyBase64Image(user.avatar)) {
        const url = await this.storeLegacyImage(user.id, 'avatar', user.avatar as string);
        if (url) {
          update.avatar = url;
          migrated += 1;
        } else {
          failed += 1;
        }
      }
      if (isLegacyBase64Image(user.background_image)) {
        const url = await this.storeLegacyImage(
          user.id,
          'background',
          user.background_image as string,
        );
        if (url) {
          update.background_image = url;
          migrated += 1;
        } else {
          failed += 1;
        }
      }

      if (Object.keys(update).length === 0) continue;
      try {
        await this.prisma.users.update({ where: { id: user.id }, data: update });
      } catch (error) {
        failed += Object.keys(update).length;
        this.logger.warn(
          `回写用户 ${user.id} 图片地址失败：${(error as Error).message}`,
        );
      }
    }

    if (migrated > 0 || failed > 0) {
      this.logger.log(`存量头像/背景图迁移完成：成功 ${migrated} 张，失败 ${failed} 张`);
    }
    return { migrated, failed };
  }

  private async storeLegacyImage(
    userId: string,
    field: 'avatar' | 'background',
    dataUrl: string,
  ): Promise<string | null> {
    const parsed = parseDataUrl(dataUrl);
    if (!parsed) {
      this.logger.warn(`用户 ${userId} 的 ${field} 图片数据无法解析，已跳过迁移`);
      return null;
    }
    const dir = field === 'avatar' ? 'user-avatars' : 'user-backgrounds';
    const objectName = `${dir}/${userId}-legacy-${Date.now()}${parsed.ext}`;
    try {
      return await this.minioService.uploadBuffer(objectName, parsed.buffer, {
        'Content-Type': parsed.mime,
      });
    } catch (error) {
      this.logger.warn(
        `用户 ${userId} 的 ${field} 图片转存失败：${(error as Error).message}`,
      );
      return null;
    }
  }
}
