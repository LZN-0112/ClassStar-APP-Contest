import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { v4 as uuidv4 } from 'uuid';
import { PrismaService } from '../../common/database/prisma.service';
import { PushService } from '../push/push.service';

@Injectable()
export class NotificationSchedulerService {
  private readonly logger = new Logger(NotificationSchedulerService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly push: PushService,
  ) {}

  /**
   * 每分钟执行一次，处理到期的催办提醒
   */
  @Cron('* * * * *')
  async handleReminders() {
    const now = new Date();

    // 回收异常中断的 processing 状态，避免提醒永久卡住
    await this.prisma.message_reminders.updateMany({
      where: {
        status: 'processing',
        remind_at: { lt: new Date(now.getTime() - 5 * 60 * 1000) },
      },
      data: { status: 'pending' },
    });

    // 查询所有到期且状态为 pending 的提醒
    const pendingReminders = await this.prisma.message_reminders.findMany({
      where: {
        status: 'pending',
        remind_at: { lte: now },
      },
      include: {
        messages: {
          include: {
            message_acks: true,
          },
        },
      },
    });

    if (pendingReminders.length === 0) {
      return;
    }

    this.logger.log(`发现 ${pendingReminders.length} 条到期提醒需要处理`);

    // 逐条处理提醒
    for (const reminder of pendingReminders) {
      try {
        // 原子抢占：多实例/重复轮询时只有一个执行者能拿到该提醒
        const claimed = await this.prisma.message_reminders.updateMany({
          where: { id: reminder.id, status: 'pending' },
          data: { status: 'processing' },
        });
        if (claimed.count === 0) {
          continue;
        }
        await this.processReminder(reminder);
      } catch (error) {
        this.logger.error(`处理提醒失败 (reminder_id: ${reminder.id})`, error.stack);
        // 单条失败不影响其他提醒的处理
      }
    }
  }

  /**
   * 每分钟执行一次，发布到期的定时通知：
   * 将 scheduled 改为 published，补建全班级已读记录并推送
   */
  @Cron('* * * * *')
  async publishScheduledMessages() {
    const due = await this.prisma.messages.findMany({
      where: { status: 'scheduled', scheduled_at: { lte: new Date() } },
      select: {
        id: true,
        class_id: true,
        publisher_id: true,
        title: true,
        content: true,
        type: true,
      },
    });
    if (due.length === 0) return;

    for (const message of due) {
      try {
        // 原子抢占：多实例/重复轮询时只有一个执行者能发布该通知
        const claimed = await this.prisma.messages.updateMany({
          where: { id: message.id, status: 'scheduled' },
          data: { status: 'published' },
        });
        if (claimed.count === 0) continue;

        const members = await this.prisma.class_members.findMany({
          where: { class_id: message.class_id },
          select: { user_id: true },
        });
        if (members.length) {
          await this.prisma.message_reads.createMany({
            data: members.map((m) => ({
              id: uuidv4(),
              message_id: message.id,
              user_id: m.user_id,
            })),
            skipDuplicates: true,
          });
        }

        // 发布者本人不需要接收推送
        const recipientIds = members
          .map((m) => m.user_id)
          .filter((id) => id !== message.publisher_id);
        if (recipientIds.length) {
          void this.push.sendMessagePush(recipientIds, {
            title: message.title,
            content: message.content,
            messageId: message.id,
            classId: message.class_id,
            type: message.type,
          });
        }
        this.logger.log(`定时通知已发布 (message_id: ${message.id})`);
      } catch (error) {
        this.logger.error(`发布定时通知失败 (message_id: ${message.id})`, error.stack);
      }
    }
  }

  /**
   * 立即处理指定提醒（用于“一键提醒”即时下发，无需等待定时任务轮询）
   */
  async processReminderById(reminderId: string) {
    // 原子抢占：避免定时任务与即时下发同时处理同一条提醒
    const claimed = await this.prisma.message_reminders.updateMany({
      where: { id: reminderId, status: 'pending' },
      data: { status: 'processing' },
    });
    if (claimed.count === 0) {
      return;
    }

    const reminder = await this.prisma.message_reminders.findUnique({
      where: { id: reminderId },
      include: {
        messages: {
          include: {
            message_acks: true,
          },
        },
      },
    });
    if (!reminder) {
      return;
    }
    await this.processReminder(reminder);
  }

  /**
   * 处理单条提醒：为未签收成员创建催办通知
   */
  private async processReminder(reminder: any) {
    const message = reminder.messages;
    if (!message) {
      this.logger.warn(`提醒关联的通知不存在 (reminder_id: ${reminder.id})`);
      await this.prisma.message_reminders.update({
        where: { id: reminder.id },
        data: { status: 'failed' },
      });
      return;
    }

    // 获取所有班级成员
    const allMembers = await this.prisma.class_members.findMany({
      where: { class_id: message.class_id },
      select: { user_id: true },
    });

    // 获取已签收成员
    const ackedUserIds = new Set(message.message_acks.map((ack: any) => ack.user_id));

    // 计算未签收成员
    const unackedMembers = allMembers.filter((m) => !ackedUserIds.has(m.user_id));

    if (unackedMembers.length === 0) {
      this.logger.log(`所有成员已签收，跳过催办 (message_id: ${message.id})`);
      await this.prisma.message_reminders.update({
        where: { id: reminder.id },
        data: { status: 'sent' },
      });
      return;
    }

    // 使用事务创建催办通知并更新提醒状态
    const reminderMessageId = uuidv4();
    const reminderTitle = `【催办】${message.title}`;
    const reminderContent = `您有一条通知尚未签收：${message.title}，请尽快处理。`;
    await this.prisma.$transaction(async (tx) => {
      // 同一次催办只生成一条通知，避免每个未签收成员各生成一条导致列表重复
      await tx.messages.create({
        data: {
          id: reminderMessageId,
          class_id: message.class_id,
          publisher_id: message.publisher_id,
          type: 'reminder',
          title: reminderTitle,
          content: reminderContent,
          require_ack: false,
          status: 'published',
        },
      });

      // 为全班初始化已读记录：未签收成员保持未读，已签收成员预置已读
      const unackedUserIds = new Set(unackedMembers.map((m) => m.user_id));
      await tx.message_reads.createMany({
        data: allMembers.map((member) => ({
          id: uuidv4(),
          message_id: reminderMessageId,
          user_id: member.user_id,
          read_at: unackedUserIds.has(member.user_id) ? null : new Date(),
        })),
      });

      // 更新提醒状态为已发送
      await tx.message_reminders.update({
        where: { id: reminder.id },
        data: { status: 'sent' },
      });
    });

    this.logger.log(
      `催办通知已发送，覆盖 ${unackedMembers.length} 位未签收成员 (message_id: ${message.id})`,
    );

    // 推送为旁路能力：只催未签收成员，失败不影响催办通知入库
    void this.push.sendMessagePush(
      unackedMembers.map((m) => m.user_id),
      {
        title: reminderTitle,
        content: reminderContent,
        messageId: reminderMessageId,
        classId: message.class_id,
        type: 'reminder',
      },
    );
  }
}
