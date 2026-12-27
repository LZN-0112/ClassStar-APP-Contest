import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { ScheduleModule } from '@nestjs/schedule';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './common/database/prisma.module';
import { RedisModule } from './common/cache/redis.module';
import { PrivacyModule } from './common/privacy/privacy.module';
import { ClassPermissionModule } from './common/permissions/class-permission.module';
import { AuthModule } from './modules/auth/auth.module';
import { ClassesModule } from './modules/classes/classes.module';
import { MessagesModule } from './modules/messages/messages.module';
import { HomeworksModule } from './modules/homeworks/homeworks.module';
import { AttendancesModule } from './modules/attendances/attendances.module';
import { FeeModule } from './modules/fee/fee.module';
import { DataModule } from './modules/data/data.module';
import { ActivitiesModule } from './modules/activities/activities.module';
import { VotesModule } from './modules/votes/votes.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { RandomDrawsModule } from './modules/random-draws/random-draws.module';
import { PomodoroModule } from './modules/pomodoro/pomodoro.module';
import { SettingsModule } from './modules/settings/settings.module';
import { FeedbackModule } from './modules/feedback/feedback.module';
import { ErrorsModule } from './modules/errors/errors.module';
import { MonitorModule } from './modules/monitor/monitor.module';
import { JwtAuthGuard } from './modules/auth/guards/jwt-auth.guard';
import { ClassIsolationGuard } from './common/guards/class-isolation.guard';
import { RoleLevelGuard } from './common/guards/role-level.guard';
import { CsrfGuard } from './common/guards/csrf.guard';
import { SecurityModule } from './common/security/security.module';
import { UploadsModule } from './common/uploads/uploads.module';
import { MaterialModule } from './modules/material/material.module';
import { ArchiveModule } from './modules/archive/archive.module';
import { AiAssistantModule } from './modules/ai-assistant/ai-assistant.module';
import { PushModule } from './modules/push/push.module';
import { ObservabilityModule } from './common/observability/observability.module';
import { MinioModule } from './common/storage/minio.module';
import { LegacyMediaMigrationService } from './common/storage/legacy-media-migration.service';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    ThrottlerModule.forRoot([
      {
        name: 'default',
        ttl: 60000,
        limit: 60,
      },
    ]),
    ScheduleModule.forRoot(),
    PrismaModule,
    RedisModule,
    PrivacyModule,
    ClassPermissionModule,
    SecurityModule,
    AuthModule,
    ClassesModule,
    MessagesModule,
    HomeworksModule,
    AttendancesModule,
    FeeModule,
    DataModule,
    ActivitiesModule,
    VotesModule,
    TasksModule,
    RandomDrawsModule,
    PomodoroModule,
    SettingsModule,
    FeedbackModule,
    ErrorsModule,
    MonitorModule,
    UploadsModule,
    MaterialModule,
    ArchiveModule,
    AiAssistantModule,
    PushModule,
    ObservabilityModule,
    MinioModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    LegacyMediaMigrationService,
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
    {
      provide: APP_GUARD,
      useClass: JwtAuthGuard,
    },
    {
      provide: APP_GUARD,
      useClass: ClassIsolationGuard,
    },
    {
      provide: APP_GUARD,
      useClass: RoleLevelGuard,
    },
    {
      provide: APP_GUARD,
      useClass: CsrfGuard,
    },
  ],
})
export class AppModule {}
