import type { DashboardData } from './DataDashboard';

type RangeDays = 7 | 14 | 30;

function round1(value: number) {
  return Math.round(value * 10) / 10;
}

function formatDate(date: Date) {
  const y = date.getFullYear();
  const m = `${date.getMonth() + 1}`.padStart(2, '0');
  const d = `${date.getDate()}`.padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 构造与后端 /data/dashboard 同构的示例看板数据（前端本地生成，教职员演示用，非真实班级数据）
 * 页面会固定展示「示例数据 · 非本班真实数据」标识
 */
export function buildDemoDashboard(range: RangeDays, userId: string): DashboardData {
  const today = new Date();
  const dates = Array.from({ length: range }, (_, idx) => {
    const d = new Date(
      today.getFullYear(),
      today.getMonth(),
      today.getDate() - (range - 1 - idx),
    );
    return formatDate(d);
  });

  const rateAt = (idx: number, base: number, amp: number, phase = 0) => {
    const value = base + amp * Math.sin((idx + phase) * 0.65);
    return round1(Math.min(100, Math.max(78, value)));
  };

  const attendanceTrend = dates.map((date, idx) => ({
    date,
    value: idx === Math.max(dates.length - 3, 0) && dates.length >= 5 ? 78.4 : rateAt(idx, 95, 4.2),
  }));
  const homeworkTrend = dates.map((date, idx) => ({
    date,
    value: idx === 1 && dates.length >= 5 ? 84.4 : rateAt(idx, 96, 3.4, 2),
  }));
  const activityTrend = dates.map((date, idx) => ({
    date,
    value: idx % 4 === 3 ? null : rateAt(idx, 91, 5, 4),
  }));
  const feeTrend = dates.map((date, idx) => {
    let income = 0;
    let expense = 0;
    if (idx === 2 || idx === Math.floor(range / 2)) income = 1800;
    if (idx === range - 4) expense = 1280;
    if (idx === range - 2) expense = 1200;
    return { date, value: { income, expense } };
  });
  // 个人趋势与个人率值保持一致：三率均为 100%
  const flatTrend = dates.map((date) => ({ date, value: 100 }));

  const noDeduction = {
    attendance: { points: 0, absent: 0, late: 0, cap: 30 },
    homework: { points: 0, notSubmitted: 0, late: 0, cap: 30 },
    activity: { points: 0, absent: 0, cap: 10 },
    total: 0,
  };

  const meRanking = {
    userId,
    name: '我',
    role: '成员',
    rank: 2,
    score: 100,
    hasData: true,
    attendanceRate: 100,
    homeworkRate: 100,
    activityRate: 100,
    attendanceCount: 6,
    homeworkCount: 8,
    activityCount: 4,
  };

  return {
    range,
    period: { startTime: dates[0], endTime: dates[dates.length - 1] },
    isCommittee: true,
    memberCount: 32,
    classScore: {
      score: 92.4,
      prevScore: 89.6,
      scoreDelta: 2.8,
      gradeKey: 'good',
      deductions: {
        attendance: { points: 2.6, absent: 4, late: 3, cap: 30 },
        homework: { points: 4, notSubmitted: 6, late: 5, cap: 30 },
        activity: { points: 1, absent: 3, cap: 10 },
        total: 7.6,
      },
      sample: {
        members: 32,
        sessions: 6,
        homeworks: 8,
        activities: 4,
        mandatoryActivities: 2,
      },
    },
    myScore: {
      userId,
      name: '我',
      role: '成员',
      roleLevel: 'member',
      score: 100,
      prevScore: 98,
      scoreDelta: 2,
      rank: 2,
      total: 32,
      scored: 30,
      hasData: true,
      rates: { attendance: 100, homework: 100, activity: 100 },
      classRates: { attendance: 96.9, homework: 97.7, activity: 92.2 },
      deductions: noDeduction,
      bonus: { perfectAttendance: 2, homeworkStreak: 2, activityActive: 1, total: 5 },
      counts: {
        attendance: { expected: 6, present: 6, late: 0, absent: 0, leave: 0 },
        homework: { expected: 8, onTime: 8, late: 0, missing: 0 },
        activity: {
          expected: 4,
          participated: 4,
          mandatoryExpected: 2,
          mandatoryParticipated: 2,
        },
      },
    },
    myTrends: {
      attendance: flatTrend,
      homework: flatTrend,
      activity: flatTrend,
    },
    metrics: {
      attendance: {
        rate: 96.9,
        present: 186,
        expected: 192,
        sessions: 6,
        absent: 4,
        late: 3,
        leave: 2,
      },
      homework: {
        rate: 97.7,
        submitted: 250,
        expected: 256,
        totalHomeworks: 8,
        late: 5,
        missing: 6,
      },
      activity: {
        rate: 92.2,
        participated: 118,
        expected: 128,
        totalActivities: 4,
        mandatoryTotal: 2,
      },
      fee: { income: 3600, expense: 2480, balance: 1120 },
    },
    previous: {
      attendanceRate: 91.8,
      homeworkSubmitRate: 93.4,
      activityParticipationRate: 88.5,
    },
    trends: {
      attendance: attendanceTrend,
      homework: homeworkTrend,
      activity: activityTrend,
      fee: feeTrend,
    },
    memberRanking: {
      total: 32,
      items: [
        {
          userId: 'demo-1',
          name: '林晓雨',
          role: '成员',
          rank: 1,
          score: 100,
          hasData: true,
          attendanceRate: 100,
          homeworkRate: 100,
          activityRate: 100,
          attendanceCount: 6,
          homeworkCount: 8,
          activityCount: 4,
        },
        meRanking,
        {
          userId: 'demo-3',
          name: '陈思远',
          role: '成员',
          rank: 3,
          score: 98.6,
          hasData: true,
          attendanceRate: 100,
          homeworkRate: 100,
          activityRate: 75,
          attendanceCount: 6,
          homeworkCount: 8,
          activityCount: 3,
        },
        {
          userId: 'demo-4',
          name: '许知夏',
          role: '成员',
          rank: 4,
          score: 95.2,
          hasData: true,
          attendanceRate: 100,
          homeworkRate: 87.5,
          activityRate: 100,
          attendanceCount: 6,
          homeworkCount: 8,
          activityCount: 4,
        },
        {
          userId: 'demo-5',
          name: '苏念',
          role: '成员',
          rank: 5,
          score: 93.8,
          hasData: true,
          attendanceRate: 83.3,
          homeworkRate: 100,
          activityRate: 100,
          attendanceCount: 6,
          homeworkCount: 8,
          activityCount: 4,
        },
      ],
      me: meRanking,
    },
  };
}

export interface DemoInsight {
  tone: 'good' | 'warn' | 'info';
  title: string;
  desc: string;
  actionKey: 'attendance' | 'homework' | 'activity' | 'fee' | 'ranking' | 'none';
}

/** 示例看板配套的示例解读（与示例数据口径一致，仅用于演示） */
export function buildDemoInsights(view: 'class' | 'mine'): DemoInsight[] {
  if (view === 'mine') {
    return [
      {
        tone: 'good',
        title: '保持全勤',
        desc: '本周期 6 次签到全部到勤，个人加分 2 分。',
        actionKey: 'attendance',
      },
      {
        tone: 'good',
        title: '作业全部按时完成',
        desc: '8 份作业全部按时提交，个人加分 2 分。',
        actionKey: 'homework',
      },
      {
        tone: 'info',
        title: '综合分 100 分',
        desc: '班级排名第 2 / 32 名，较上期提高 2 分。',
        actionKey: 'none',
      },
    ];
  }
  return [
    {
      tone: 'good',
      title: '出勤率 96.9% 保持高位',
      desc: '本周期 6 次签到，缺勤 4 人次、迟到 3 人次，上期为 91.8%。',
      actionKey: 'attendance',
    },
    {
      tone: 'warn',
      title: '6 份作业未交',
      desc: '8 次作业应交 256 份，已交 250 份，未交 6 份，可提醒同学补交。',
      actionKey: 'homework',
    },
    {
      tone: 'info',
      title: '班费结余 1120 元',
      desc: '周期内收入 3600 元、支出 2480 元，累计结余 1120 元。',
      actionKey: 'fee',
    },
  ];
}
