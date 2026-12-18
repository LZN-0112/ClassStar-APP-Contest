import { Module } from '@nestjs/common';
import { SettingsController } from './settings.controller';
import { SettingsService } from './settings.service';
import { MinioModule } from '@/common/storage/minio.module';

@Module({
  imports: [MinioModule],
  controllers: [SettingsController],
  providers: [SettingsService],
})
export class SettingsModule {}
