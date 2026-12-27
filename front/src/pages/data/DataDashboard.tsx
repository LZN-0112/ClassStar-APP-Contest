import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  CalendarDays,
  ChevronRight,
  CircleHelp,
  Eye,
  Info,
  ListChecks,
  MessageCircle,
  RefreshCw,
  School,
  Sparkles,
  TrendingUp,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import PhoneFrame from '@/components/layout/PhoneFrame';
import StatusBar from '@/components/layout/StatusBar';
import BottomSheet from '@/components/ui/BottomSheet';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useStatusBarStyle } from '@/hooks/useStatusBarStyle';
import { api } from '@/lib/api';
import { isNative } from '@/lib/capacitor';
import { cn } from '@/lib/utils';
import { buildDemoDashboard, buildDemoInsights } from './dashboardDemo';

type RangeDays = 7 | 14 | 30;
type TrendKey = 'attendance' | 'homework' | 'activity' | 'fee';

interface RatePoint {
  date: string;
  value: number | null;
}

interface FeePoint {
  date: string;
  value: { income: number; expense: number };
}

interface RankingItem {
  userId: string;
  name: string;
  role: string;
  rank: number;
  score: number | null;
  hasData: boolean;
  attendanceRate: number | null;
  homeworkRate: number | null;
  activityRate: number | null;
  attendanceCount: number;
  homeworkCount: number;
  activityCount: number;
}

interface DeductionBlock {
  attendance: { points: number; absent: number; late: number; cap: number };
  homework: { points: number; notSubmitted: number; late: number; cap: number };
  activity: { points: number; absent: number; cap: number };
  total: number;
}

interface BonusBlock {
  perfectAttendance: number;
  homeworkStreak: number;
  activityActive: number;
  total: number;
}

interface ClassScore {
  score: number | null;
  prevScore: number | null;
  scoreDelta: number | null;
  gradeKey: string;
  deductions: DeductionBlock;
  sample: {
    members: number;
    sessions: number;
    homeworks: number;
    activities: number;
    mandatoryActivities: number;
  };
}

interface MemberCounts {
  attendance: { expected: number; present: number; late: number; absent: number; leave: number };
  homework: { expected: number; onTime: number; late: number; missing: number };
  activity: {
    expected: number;
    participated: number;
    mandatoryExpected: number;
    mandatoryParticipated: number;
  };
}

interface MyScore {
  userId: string;
  name: string;
  role: string;
  roleLevel: string;
  score: number | null;
  prevScore: number | null;
  scoreDelta: number | null;
  rank: number;
  total: number;
  scored: number;
  hasData: boolean;
  rates: { attendance: number | null; homework: number | null; activity: number | null };
  classRates: { attendance: number; homework: number; activity: number };
  deductions: DeductionBlock;
  bonus: BonusBlock;
  counts: MemberCounts | null;
}

export interface DashboardData {
  range: number;
  period: { startTime: string; endTime: string };
  isCommittee: boolean;
  memberCount: number;
  classScore: ClassScore;
  myScore: MyScore | null;
  myTrends: {
    attendance: RatePoint[];
    homework: RatePoint[];
    activity: RatePoint[];
  } | null;
  metrics: {
    attendance: {
      rate: number;
      present: number;
      expected: number;
      sessions: number;
      absent: number;
      late: number;
      leave: number;
    };
    homework: {
      rate: number;
      submitted: number;
      expected: number;
      totalHomeworks: number;
      late: number;
      missing: number;
    };
    activity: {
      rate: number;
      participated: number;
      expected: number;
      totalActivities: number;
      mandatoryTotal: number;
    };
    fee: { income: number; expense: number; balance: number };
  };
  previous: {
    attendanceRate: number | null;
    homeworkSubmitRate: number | null;
    activityParticipationRate: number | null;
  };
  trends: {
    attendance: RatePoint[];
    homework: RatePoint[];
    activity: RatePoint[];
    fee: FeePoint[];
  };
  memberRanking: {
    total: number;
    items: RankingItem[];
    me: RankingItem | null;
  };
}

interface StatusChip {
  text: string;
  color: string;
  bg: string;
}

const ACCENT = '#0062FF';

/** 封面高度：滚动此距离后顶栏完全落下 */
const COVER_H = 200;

function clamp01(v: number) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

const RANGE_OPTIONS: { value: RangeDays; label: string }[] = [
  { value: 7, label: '近7天' },
  { value: 14, label: '近14天' },
  { value: 30, label: '近30天' },
];

const TREND_TABS: { key: TrendKey; label: string }[] = [
  { key: 'attendance', label: '出勤率' },
  { key: 'homework', label: '作业提交' },
  { key: 'activity', label: '活动参与' },
  { key: 'fee', label: '班费收支' },
];

const RATE_TREND_META: Record<
  'attendance' | 'homework' | 'activity',
  { color: string; name: string; empty: string }
> = {
  attendance: { color: ACCENT, name: '出勤率', empty: '该周期内暂无签到数据' },
  homework: { color: '#F97316', name: '提交率', empty: '该周期内暂无作业数据' },
  activity: { color: '#7C3AED', name: '参与率', empty: '该周期内暂无活动数据' },
};

const HELP_ROWS: { title: string; desc: string }[] = [
  {
    title: '考勤签到率',
    desc: '统计周期内实到人次 ÷ 应到人次（按每次签到实际覆盖的成员计算），迟到计入实到，已批准请假不计入应到。',
  },
  {
    title: '作业提交率',
    desc: '已提交份数 ÷ 应交份数（按成员入班时间计算应交），补交计为已交但按迟交扣分。',
  },
  {
    title: '活动参与率',
    desc: '报名并参加人数 ÷ 应参与人数；活动区分强制与自愿，仅强制活动计入考核。',
  },
  {
    title: '班费结余',
    desc: '全部收入减去全部支出，为累计值，不受统计周期影响。',
  },
  {
    title: '综合评分（扣分制）',
    desc: '100 分基线：缺勤 -0.5/人次、迟到 -0.2/人次、未交作业 -0.5/份、迟交 -0.2/份；考勤与作业各封顶 30 分，总分最低 0 分。',
  },
  {
    title: '个人加分',
    desc: '全勤 +2、作业全部按时提交 +2、强制活动全部参与 +1，个人综合分最高 100 分。',
  },
  {
    title: '成员排行',
    desc: '按个人综合分（100 分基线 − 扣分 + 加分）排序；暂无记录时全员按 100 分并列展示。普通成员仅可查看本人数据。',
  },
];

function formatPercent(value: number) {
  const rounded = Math.round(value * 10) / 10;
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1)}%`;
}

function formatMoney(value: number) {
  return Number(value || 0).toLocaleString('zh-CN', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
}

function shortDate(iso: string) {
  return iso.slice(5);
}

function rateStatus(rate: number, hasData: boolean): StatusChip {
  if (!hasData) return { text: '暂无数据', color: '#94A3B8', bg: '#F1F5F9' };
  if (rate >= 90) return { text: '优秀', color: '#16A34A', bg: '#DCFCE7' };
  if (rate >= 75) return { text: '良好', color: '#1565D8', bg: '#E8F0FF' };
  if (rate >= 60) return { text: '一般', color: '#B45309', bg: '#FEF3C7' };
  return { text: '需关注', color: '#DC2626', bg: '#FEE2E2' };
}

function gradeOf(score: number) {
  if (score >= 90) return { text: '表现优秀', color: '#16A34A' };
  if (score >= 80) return { text: '整体良好', color: ACCENT };
  if (score >= 70) return { text: '基本合格', color: '#B45309' };
  return { text: '需要提升', color: '#DC2626' };
}

function deltaText(delta: number, label = '较上期') {
  const arrow = delta > 0 ? '↑' : delta < 0 ? '↓' : '→';
  return `${label} ${arrow}${Math.abs(delta).toFixed(1)}%`;
}

interface MetricCardProps {
  icon: LucideIcon;
  label: string;
  value: string;
  detail: string;
  progress?: number;
  status: StatusChip;
  delta?: number | null;
  deltaLabel?: string;
  hint?: string;
  accent: string;
  onOpen: () => void;
}

function MetricCard({
  icon: Icon,
  label,
  value,
  detail,
  progress,
  status,
  delta,
  deltaLabel,
  hint,
  accent,
  onOpen,
}: MetricCardProps) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full flex-col gap-2 rounded-2xl border border-[#EDF1F7] bg-white p-3.5 text-left shadow-[0_6px_18px_-12px_rgba(15,23,42,0.35)] transition-transform active:scale-[0.98]"
    >
      <div className="flex items-start justify-between gap-2">
        <span
          className="flex h-8 w-8 items-center justify-center rounded-lg"
          style={{ backgroundColor: `${accent}14` }}
        >
          <Icon className="h-4 w-4" style={{ color: accent }} strokeWidth={2} />
        </span>
        <span
          className="rounded-full px-2 py-[2px] font-body text-[10px] font-semibold"
          style={{ color: status.color, backgroundColor: status.bg }}
        >
          {status.text}
        </span>
      </div>

      <div>
        <div className="font-body text-[11px] text-[#64748B]">{label}</div>
        <div className="mt-0.5 font-data text-[24px] font-bold leading-tight text-[#0F172A]">
          {value}
        </div>
      </div>

      {typeof progress === 'number' ? (
        <div className="h-[4px] w-full overflow-hidden rounded-full bg-[#EEF2F8]">
          <div
            className="h-full rounded-full transition-[width] duration-700 ease-out"
            style={{ width: `${Math.min(Math.max(progress, 0), 100)}%`, backgroundColor: accent }}
          />
        </div>
      ) : null}

      <div className="font-body text-[10px] leading-relaxed text-[#94A3B8]">{detail}</div>

      <div className="mt-auto flex items-center justify-between border-t border-[#F1F5F9] pt-2">
        {hint ? (
          <span className="font-body text-[10px] text-[#94A3B8]">{hint}</span>
        ) : delta === undefined ? (
          <span className="font-body text-[10px] text-[#94A3B8]">累计值</span>
        ) : delta === null ? (
          <span className="font-body text-[10px] text-[#94A3B8]">暂无对比数据</span>
        ) : (
          <span
            className={`flex items-center gap-0.5 font-data text-[10px] font-semibold ${
              delta >= 0 ? 'text-[#16A34A]' : 'text-[#DC2626]'
            }`}
          >
            {delta >= 0 ? (
              <ArrowUpRight className="h-3 w-3" strokeWidth={2} />
            ) : (
              <ArrowDownRight className="h-3 w-3" strokeWidth={2} />
            )}
            {deltaText(delta, deltaLabel)}
          </span>
        )}
        <span className="flex items-center gap-0.5 font-body text-[10px] font-medium" style={{ color: accent }}>
          明细
          <ChevronRight className="h-3 w-3" strokeWidth={2} />
        </span>
      </div>
    </button>
  );
}

interface ChartSeries {
  name: string;
  color: string;
  values: (number | null)[];
  suffix: string;
}

interface TrendChartProps {
  labels: string[];
  series: ChartSeries[];
  scaleMax: number;
  axisLabels: [string, string, string];
  hasData: boolean;
  emptyText: string;
}

function TrendChart({ labels, series, scaleMax, axisLabels, hasData, emptyText }: TrendChartProps) {
  const [active, setActive] = useState<number | null>(null);
  const total = labels.length;

  if (total === 0 || !hasData) {
    return (
      <div className="flex h-[170px] w-full flex-col items-center justify-center gap-2 rounded-xl bg-[#F8FAFC]">
        <BarChart3 className="h-7 w-7 text-[#CBD5E1]" strokeWidth={1.6} />
        <span className="font-body text-[11px] text-[#94A3B8]">{emptyText}</span>
      </div>
    );
  }

  const xFor = (index: number) =>
    total > 1 ? 2 + (index / (total - 1)) * 96 : 50;
  const yFor = (value: number) =>
    6 + (1 - Math.min(Math.max(value, 0), scaleMax) / scaleMax) * 88;

  const seriesPaths = series.map((item) => {
    const points = item.values
      .map((value, index) =>
        value === null ? null : { x: xFor(index), y: yFor(value) },
      )
      .filter((point): point is { x: number; y: number } => point !== null);

    let line = '';
    let started = false;
    item.values.forEach((value, index) => {
      if (value === null) {
        started = false;
        return;
      }
      line += `${started ? 'L' : 'M'}${xFor(index)} ${yFor(value)} `;
      started = true;
    });

    const area =
      points.length > 1
        ? `M${points[0].x} 94 L${points.map((p) => `${p.x} ${p.y}`).join(' L')} L${points[points.length - 1].x} 94 Z`
        : '';

    return { ...item, points, line: line.trim(), area };
  });

  const activeLabel = active !== null ? labels[active] : null;
  const activeX = active !== null ? xFor(active) : 0;
  const activeValue =
    active !== null
      ? series.reduce<number | null>((found, item) => {
          if (found !== null) return found;
          return item.values[active] ?? null;
        }, null)
      : null;
  const activeY = activeValue !== null ? yFor(activeValue) : 50;

  return (
    <div className="flex w-full gap-1.5">
      <div className="flex h-[150px] flex-col justify-between py-[8px] font-data text-[9px] text-[#CBD5E1]">
        <span>{axisLabels[0]}</span>
        <span>{axisLabels[1]}</span>
        <span>{axisLabels[2]}</span>
      </div>

      <div className="flex-1">
        <div className="relative h-[150px] w-full">
          <div className="pointer-events-none absolute inset-0 flex flex-col justify-between py-[8px]">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-px w-full bg-[#EEF2F8]" />
            ))}
          </div>

          <svg
            className="absolute inset-0 h-full w-full"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden
          >
            {seriesPaths.map((item) => (
              <g key={item.name}>
                {item.area ? (
                  <path d={item.area} fill={item.color} fillOpacity={0.09} />
                ) : null}
                <path
                  d={item.line}
                  fill="none"
                  stroke={item.color}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              </g>
            ))}
          </svg>

          {active !== null && (
            <div
              className="pointer-events-none absolute top-0 h-full w-px bg-[#94A3B8]/40"
              style={{ left: `${activeX}%` }}
            />
          )}

          {seriesPaths.map((item) =>
            item.points.map((point, index) => (
              <span
                key={`${item.name}-${index}`}
                className="pointer-events-none absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-white"
                style={{
                  left: `${point.x}%`,
                  top: `${point.y}%`,
                  backgroundColor: item.color,
                }}
              />
            )),
          )}

          <div className="absolute inset-0 flex">
            {labels.map((label, index) => (
              <button
                key={`${label}-${index}`}
                type="button"
                onClick={() => setActive(active === index ? null : index)}
                className="h-full flex-1"
                aria-label={`查看 ${label} 数据`}
              />
            ))}
          </div>

          {active !== null && activeLabel ? (
            <div
              className="pointer-events-none absolute z-10 whitespace-nowrap rounded-lg bg-[#0F172A] px-2.5 py-1.5 shadow-lg"
              style={{
                left: `${Math.min(Math.max(activeX, 16), 84)}%`,
                top: `${activeY}%`,
                transform: `translate(-50%, ${activeY > 30 ? 'calc(-100% - 8px)' : '8px'})`,
              }}
            >
              <div className="font-data text-[9px] text-white/60">{shortDate(activeLabel)}</div>
              {series.map((item) => {
                const value = item.values[active];
                return (
                  <div
                    key={item.name}
                    className="flex items-center gap-1 font-data text-[10px] font-semibold text-white"
                  >
                    <span
                      className="h-1 w-1 rounded-full"
                      style={{ backgroundColor: item.color }}
                    />
                    {value === null
                      ? '无数据'
                      : item.suffix === '%'
                        ? formatPercent(value)
                        : `¥${formatMoney(value)}`}
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>

        <div className="relative mt-2 h-3 w-full font-data text-[9px] text-[#94A3B8]">
          {labels.map((label, index) => {
            const step = Math.max(1, Math.ceil(total / 4));
            if (index % step !== 0 && index !== total - 1) return null;
            return (
              <span
                key={`${label}-${index}`}
                className="absolute top-0 whitespace-nowrap"
                style={{
                  left: `${xFor(index)}%`,
                  transform:
                    index === 0
                      ? 'translateX(0)'
                      : index === total - 1
                        ? 'translateX(-100%)'
                        : 'translateX(-50%)',
                }}
              >
                {shortDate(label)}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}

type InsightTone = 'good' | 'warn' | 'info';
type InsightActionKey = 'attendance' | 'homework' | 'activity' | 'fee' | 'ranking' | 'none';

interface Insight {
  tone: InsightTone;
  title: string;
  desc: string;
  actionKey?: InsightActionKey;
}

interface AiInsightResult {
  mode: 'data' | 'empty';
  source: 'ai' | 'unavailable' | 'none';
  insights: { tone: InsightTone; title: string; desc: string; actionKey: InsightActionKey }[];
}

/** 洞察条目对应的「行动」入口：只按固定白名单映射，避免模型输出任意路径 */
function insightActionTarget(key: InsightActionKey | undefined, view: 'class' | 'mine') {
  if (!key || key === 'none') return null;
  if (view === 'mine') {
    switch (key) {
      case 'attendance':
        return { label: '我的考勤', path: '/my-attendance' };
      case 'homework':
        return { label: '我的作业', path: '/my-homework' };
      case 'activity':
        return { label: '我的报名', path: '/my-registration' };
      default:
        return null;
    }
  }
  switch (key) {
    case 'attendance':
      return { label: '查看考勤', path: '/attendance-report' };
    case 'homework':
      return { label: '查看作业', path: '/homework-list' };
    case 'activity':
      return { label: '查看活动', path: '/activity-list' };
    case 'fee':
      return { label: '查看班费', path: '/finance-report' };
    case 'ranking':
      return { label: '查看成员', path: '/member-list' };
    default:
      return null;
  }
}

/** 班级是否本周期完全没有可用数据（签到/作业/活动/班费记录均为空；无记录时各项按 100 基线展示） */
function isDashboardEmpty(d: DashboardData) {
  const sample = d.classScore.sample;
  const fee = d.metrics.fee;
  return (
    sample.sessions === 0 &&
    sample.homeworks === 0 &&
    sample.activities === 0 &&
    fee.income === 0 &&
    fee.expense === 0 &&
    fee.balance === 0
  );
}

const TONE_META: Record<Insight['tone'], { color: string; bg: string; icon: LucideIcon }> = {
  good: { color: '#16A34A', bg: '#DCFCE7', icon: Sparkles },
  warn: { color: '#B45309', bg: '#FEF3C7', icon: AlertTriangle },
  info: { color: ACCENT, bg: '#EDF1FD', icon: Info },
};

const RANK_BADGE = [
  { bg: '#FEF3C7', color: '#B45309' },
  { bg: '#E2E8F0', color: '#475569' },
  { bg: '#FDE68A', color: '#92400E' },
];

const AVATAR_COLORS = ['#0062FF', '#7C3AED', '#F97316', '#2F9E86', '#DB2777', '#0891B2'];

function RankingRow({ item, isMe }: { item: RankingItem; isMe: boolean }) {
  const badge =
    item.rank <= 3 ? RANK_BADGE[item.rank - 1] : { bg: '#F1F5F9', color: '#94A3B8' };
  const avatarColor =
    AVATAR_COLORS[(item.name.charCodeAt(0) + item.name.length) % AVATAR_COLORS.length];

  return (
    <div
      className={`flex items-center gap-2.5 rounded-xl px-2 py-2 ${
        isMe ? 'bg-[#EDF1FD]' : ''
      }`}
    >
      <span
        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full font-data text-[10px] font-bold"
        style={{ backgroundColor: badge.bg, color: badge.color }}
      >
        {item.rank}
      </span>
      <span
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full font-body text-[12px] font-semibold text-white"
        style={{ backgroundColor: avatarColor }}
      >
        {item.name.slice(0, 1)}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <span className="truncate font-body text-[12px] font-semibold text-[#0F172A]">
            {item.name}
          </span>
          {isMe ? (
            <span className="rounded bg-white px-1 py-[1px] font-body text-[9px] font-semibold text-[#0062FF]">
              我
            </span>
          ) : null}
          {item.role && item.role !== '学生' ? (
            <span className="shrink-0 rounded bg-[#F1F5F9] px-1 py-[1px] font-body text-[9px] text-[#64748B]">
              {item.role}
            </span>
          ) : null}
        </div>
        <div className="mt-0.5 flex flex-wrap gap-x-2 font-data text-[9px] text-[#94A3B8]">
          <span>出勤 {formatPercent(item.attendanceRate ?? 100)}</span>
          <span>作业 {formatPercent(item.homeworkRate ?? 100)}</span>
          <span>活动 {formatPercent(item.activityRate ?? 100)}</span>
        </div>
      </div>
      <div className="shrink-0 text-right">
        <div className="font-data text-[16px] font-bold leading-tight text-[#0F172A]">
          {item.score ?? 100}
        </div>
        <div className="font-body text-[9px] text-[#94A3B8]">综合分</div>
      </div>
    </div>
  );
}

export default function DataDashboard() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useCurrentUser();
  const classId = user?.classId;

  const [range, setRange] = useState<RangeDays>(30);
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);
  const [trendKey, setTrendKey] = useState<TrendKey>('attendance');
  const [view, setView] = useState<'class' | 'mine'>('class');
  const [helpOpen, setHelpOpen] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);
  /** 近 7 天无记录自动回退到近 30 天后的提示条 */
  const [autoFallback, setAutoFallback] = useState(false);
  /** 示例看板模式（本地示例数据，顶部固定标注示例） */
  const [sampleMode, setSampleMode] = useState(false);
  const [aiInsight, setAiInsight] = useState<AiInsightResult | null>(null);
  const [aiInsightLoading, setAiInsightLoading] = useState(false);
  const autoTriedRef = useRef(false);
  const fallbackPendingRef = useRef(false);

  /** 顶栏图标/文字是否已切到深色（相对浅色顶栏底） */
  const [darkInk, setDarkInk] = useState(false);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const coverRef = useRef<HTMLDivElement>(null);
  const barBgRef = useRef<HTMLDivElement>(null);
  const darkInkRef = useRef(false);
  const blurRef = useRef(false);

  useStatusBarStyle(!darkInk);

  /** 滚动驱动顶部折叠：p=0 封面铺满，p=1 顶栏完全落下 */
  useEffect(() => {
    const scroller = scrollerRef.current;
    const header = headerRef.current;
    const bar = barRef.current;
    const cover = coverRef.current;
    if (!scroller || !header || !bar || !cover) return;

    let raf = 0;
    const apply = () => {
      raf = 0;
      // D = 封面高度 − 顶栏高度：p 从 0 到 1 刚好让封面完全退出顶栏
      const distance = Math.max(cover.offsetHeight - bar.offsetHeight, 1);
      const p = clamp01(scroller.scrollTop / distance);
      header.style.setProperty('--bar-a', p.toFixed(3));
      header.style.setProperty('--title-a', clamp01((p - 0.7) / 0.3).toFixed(3));
      // 封面快要滚出时把底色补实，避免滚到底后内容从底边渐隐区透出
      header.style.setProperty('--solid-a', clamp01((p - 0.86) / 0.14).toFixed(3));
      // 底色出现后叠加磨砂，让半透明白压在封面上时是玻璃质感而不是一块灰板
      const nextBlur = p > 0.2;
      if (nextBlur !== blurRef.current) {
        blurRef.current = nextBlur;
        const bg = barBgRef.current;
        if (bg) {
          const value = nextBlur ? 'saturate(160%) blur(14px)' : '';
          bg.style.backdropFilter = value;
          bg.style.setProperty('-webkit-backdrop-filter', value);
        }
      }
      // 明暗切换加滞回，避免在临界点来回抖动
      const nextDark = darkInkRef.current ? p > 0.5 : p > 0.62;
      if (nextDark !== darkInkRef.current) {
        darkInkRef.current = nextDark;
        setDarkInk(nextDark);
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(apply);
    };

    apply();
    scroller.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      scroller.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
    };
  }, []);

  useEffect(() => {
    if (!classId) {
      setLoading(false);
      return;
    }
    // 示例看板：全部用本地示例数据渲染，不请求后端
    if (sampleMode) {
      setData(buildDemoDashboard(range, user?.id || 'demo-me'));
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    api
      .get('/data/dashboard', { params: { classId, range } })
      .then((res) => {
        if (cancelled) return;
        const fetched = (res.data?.data || res.data) as DashboardData;
        // 近 7 天完全没有记录时自动回退到近 30 天，避免第一眼只看到空状态
        if (range === 7 && isDashboardEmpty(fetched) && !autoTriedRef.current) {
          autoTriedRef.current = true;
          fallbackPendingRef.current = true;
          setRange(30);
          return;
        }
        if (fallbackPendingRef.current && range === 30) {
          fallbackPendingRef.current = false;
          if (!isDashboardEmpty(fetched)) setAutoFallback(true);
        }
        setData(fetched);
      })
      .catch(() => {
        if (cancelled) return;
        // 已有数据时保留旧数据，避免切换周期整块闪白
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [classId, range, reloadKey, sampleMode, user?.id]);

  const isCommittee = !!data?.isCommittee;
  const activeView: 'class' | 'mine' = isCommittee ? view : 'mine';
  const effectiveTrendKey: TrendKey =
    activeView === 'mine' && trendKey === 'fee' ? 'attendance' : trendKey;

  const viewScore = useMemo(() => {
    if (!data) return null;
    if (activeView === 'class') {
      const cs = data.classScore;
      // 无记录时按满分基线 100 展示，有扣分项后递减
      const score = cs?.score ?? 100;
      const sample = cs?.sample;
      const eventCount = sample
        ? sample.sessions + sample.homeworks + sample.activities
        : 0;
      return {
        score,
        delta: cs?.scoreDelta ?? null,
        grade: gradeOf(score),
        deductions: cs?.deductions ?? null,
        bonus: null as BonusBlock | null,
        rankText: null as string | null,
        sampleNote:
          eventCount === 0
            ? '暂无扣分记录，默认按满分 100 展示'
            : eventCount < 3
              ? '考核样本较少，分数仅供参考'
              : null,
      };
    }
    const me = data.myScore;
    const score = me?.score ?? 100;
    return {
      score,
      delta: me?.scoreDelta ?? null,
      grade: gradeOf(score),
      deductions: me?.deductions ?? null,
      bonus: me?.bonus ?? null,
      rankText: me ? `班级第 ${me.rank} / ${me.total} 名` : null,
      sampleNote: me && !me.hasData ? '暂无扣分记录，默认按满分 100 展示' : null,
    };
  }, [data, activeView]);

  const myRates = data?.myScore?.rates ?? null;
  const myCounts = data?.myScore?.counts ?? null;
  const classRates = data?.myScore?.classRates ?? null;

  const rankingPreview = useMemo(() => {
    if (!data) return { items: [] as RankingItem[], me: null as RankingItem | null };
    // 无记录时全员按 100 分基线并列展示
    return { items: data.memberRanking.items, me: data.memberRanking.me };
  }, [data]);

  // 数据看板 AI 解读：异步请求后端（后端只做解读、数字由后端核对），失败时前端用本地规则兜底
  useEffect(() => {
    if (!data || !classId || sampleMode) {
      setAiInsight(null);
      setAiInsightLoading(false);
      return;
    }
    const targetView = activeView;
    const viewEmpty =
      targetView === 'mine' ? !data.myScore?.hasData : isDashboardEmpty(data);
    if (viewEmpty) {
      setAiInsight({ mode: 'empty', source: 'none', insights: [] });
      setAiInsightLoading(false);
      return;
    }
    let cancelled = false;
    setAiInsight(null);
    setAiInsightLoading(true);
    api
      .get('/data/dashboard/insight', {
        params: { classId, range: data.range, view: targetView },
      })
      .then((res) => {
        if (cancelled) return;
        setAiInsight((res.data?.data || res.data) as AiInsightResult);
      })
      .catch(() => {
        if (cancelled) return;
        setAiInsight({ mode: 'data', source: 'unavailable', insights: [] });
      })
      .finally(() => {
        if (!cancelled) setAiInsightLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [data, classId, range, activeView, sampleMode]);

  const insights = useMemo(() => {
    if (!data) return [] as Insight[];
    const list: Insight[] = [];

    // 普通成员只基于本人数据生成洞察，不暴露班级明细
    if (activeView === 'mine') {
      const me = data.myScore;
      if (!me || !me.hasData || !me.counts) {
        return [
          {
            tone: 'good',
            title: '综合分满分 100 分',
            desc: '暂无扣分记录，默认按满分基线展示；出现缺勤、未交作业等情况会自动递减。',
            actionKey: 'none',
          },
          {
            tone: 'info',
            title: '出勤基线 100%',
            desc: '当前暂无签到记录，发布签到后未到或迟到会按规则扣分。',
            actionKey: 'attendance',
          },
          {
            tone: 'info',
            title: '作业基线 100%',
            desc: '当前暂无作业记录，布置作业后未交或迟交会按规则扣分。',
            actionKey: 'homework',
          },
        ] as Insight[];
      }
      const att = me.counts.attendance;
      if (att.expected > 0) {
        if (att.absent + att.late === 0) {
          list.push({
            tone: 'good',
            title: '考勤全勤',
            desc: `${att.expected} 次签到全部到勤，个人加分 +2。`,
            actionKey: 'attendance',
          });
        } else {
          list.push({
            tone: 'warn',
            title: `考勤扣 ${me.deductions.attendance.points} 分`,
            desc: `缺勤 ${att.absent} 人次、迟到 ${att.late} 人次；已批准请假 ${att.leave} 次不计入。`,
            actionKey: 'attendance',
          });
        }
      }
      const hw = me.counts.homework;
      if (hw.expected > 0) {
        if (hw.missing === 0 && hw.late === 0) {
          list.push({
            tone: 'good',
            title: '作业全部按时完成',
            desc: `${hw.expected} 份作业全部按时提交，个人加分 +2。`,
            actionKey: 'homework',
          });
        } else if (hw.missing === 0) {
          list.push({
            tone: 'warn',
            title: `${hw.late} 份作业迟交`,
            desc: '迟交每份扣 0.2 分，全部按时提交可加 2 分。',
            actionKey: 'homework',
          });
        } else {
          list.push({
            tone: 'warn',
            title: `${hw.missing} 份作业未交`,
            desc: '每份未交扣 0.5 分，补交按迟交（-0.2）计，可尽快补交。',
            actionKey: 'homework',
          });
        }
      }
      const act = me.counts.activity;
      if (act.mandatoryExpected > 0) {
        const remaining = act.mandatoryExpected - act.mandatoryParticipated;
        list.push({
          tone: remaining === 0 ? 'good' : 'warn',
          title: remaining === 0 ? '强制活动全部参与' : `还有 ${remaining} 场强制活动未参与`,
          desc: `本周期强制活动 ${act.mandatoryExpected} 场，已参与 ${act.mandatoryParticipated} 场，全部参与加 1 分。`,
          actionKey: 'activity',
        });
      } else if (act.expected > 0) {
        list.push({
          tone: 'info',
          title: `参与 ${act.participated}/${act.expected} 场活动`,
          desc: '本周期暂无强制活动，自愿活动不计入考核扣分。',
          actionKey: 'activity',
        });
      }
      return list.slice(0, 3);
    }

    const ded = data.classScore?.deductions;
    if (ded && ded.total > 0) {
      list.push({
        tone: 'warn',
        title: `本周期累计扣 ${ded.total} 分`,
        desc: `考勤 -${ded.attendance.points}（缺勤 ${ded.attendance.absent}、迟到 ${ded.attendance.late}），作业 -${ded.homework.points}（未交 ${ded.homework.notSubmitted}、迟交 ${ded.homework.late}）。`,
        actionKey: 'attendance',
      });
    }

    const attendanceValues =
      data.metrics.attendance.expected > 0
        ? data.trends.attendance
            .map((point) => point.value)
            .filter((value): value is number => value !== null)
        : [];
    if (attendanceValues.length > 0) {
      const low = attendanceValues.filter((value) => value < 80);
      if (low.length > 0) {
        list.push({
          tone: 'warn',
          title: `${low.length} 天出勤率低于 80%`,
          desc: `最低 ${formatPercent(Math.min(...low))}，建议在班级群提醒按时签到。`,
          actionKey: 'attendance',
        });
      } else {
        const average =
          attendanceValues.reduce((sum, value) => sum + value, 0) / attendanceValues.length;
        list.push({
          tone: 'good',
          title: '出勤表现稳定',
          desc: `近 ${data.range} 天平均出勤率 ${formatPercent(average)}。`,
          actionKey: 'attendance',
        });
      }
    }

    const homeworkValues =
      data.metrics.homework.expected > 0
        ? data.trends.homework
            .map((point) => point.value)
            .filter((value): value is number => value !== null)
        : [];
    if (homeworkValues.length > 0) {
      const low = homeworkValues.filter((value) => value < 80);
      if (low.length > 0) {
        list.push({
          tone: 'warn',
          title: `${low.length} 天作业提交率不足`,
          desc: `当前周期提交率 ${formatPercent(data.metrics.homework.rate)}，可提醒未交同学补交。`,
          actionKey: 'homework',
        });
      } else {
        list.push({
          tone: 'good',
          title: '作业提交情况良好',
          desc: `当前周期提交率 ${formatPercent(data.metrics.homework.rate)}。`,
          actionKey: 'homework',
        });
      }
    }

    const fee = data.metrics.fee;
    if (fee.balance < 0) {
      list.push({
        tone: 'warn',
        title: '班费已经超支',
        desc: `当前结余 -¥${formatMoney(Math.abs(fee.balance))}，建议暂停非必要支出。`,
        actionKey: 'fee',
      });
    } else if (fee.income > 0 || fee.expense > 0 || fee.balance > 0) {
      list.push({
        tone: fee.expense > fee.income ? 'warn' : 'info',
        title: '班费收支',
        desc: `近 ${data.range} 天收入 ¥${formatMoney(fee.income)}，支出 ¥${formatMoney(fee.expense)}，结余 ¥${formatMoney(fee.balance)}。`,
        actionKey: 'fee',
      });
    }

    if (data.metrics.activity.totalActivities > 0) {
      list.push({
        tone: 'info',
        title: `举办 ${data.metrics.activity.totalActivities} 场活动`,
        desc: `平均参与率 ${formatPercent(data.metrics.activity.rate)}，其中强制活动 ${data.metrics.activity.mandatoryTotal} 场。`,
        actionKey: 'activity',
      });
    }
    if (list.length === 0) {
      return [
        {
          tone: 'good',
          title: '综合表现 100 分',
          desc: '暂无扣分记录，考勤、作业与活动均按满分基线展示。',
          actionKey: 'none',
        },
        {
          tone: 'info',
          title: '考勤基线 100%',
          desc: '有同学未签到或迟到时，出勤率与综合分会自动往下递减。',
          actionKey: 'attendance',
        },
        {
          tone: 'info',
          title: '作业基线 100%',
          desc: '有同学未交或迟交作业时，提交率与综合分会自动往下递减。',
          actionKey: 'homework',
        },
      ] as Insight[];
    }
    return list.slice(0, 3);
  }, [data, activeView]);

  const classEmpty = !!data && isDashboardEmpty(data);
  const viewHasData = !!data && (activeView === 'class' ? !classEmpty : !!data.myScore?.hasData);
  const aiInsightItems =
    sampleMode && data
      ? buildDemoInsights(activeView)
      : aiInsight?.mode === 'data' && aiInsight.source === 'ai'
        ? aiInsight.insights
        : [];
  const usingAiInsight = aiInsightItems.length > 0;
  // 数据洞察与 AI 解读合并展示：AI 不可用时回退本地规则洞察（无记录时为满分基线说明）
  const insightList: Insight[] = usingAiInsight ? aiInsightItems : insights;
  const insightBadge = sampleMode
    ? '示例解读'
    : usingAiInsight
      ? 'AI 生成'
      : aiInsightLoading && viewHasData
        ? 'AI 解读中'
        : viewHasData
          ? '本地规则'
          : '满分基线';

  const handleRangeSelect = (next: RangeDays) => {
    setAutoFallback(false);
    setRange(next);
  };
  const handleEnterSample = () => {
    setAutoFallback(false);
    setSampleMode(true);
  };
  const handleExitSample = () => {
    setSampleMode(false);
    setData(null);
    setLoading(true);
    setReloadKey((key) => key + 1);
  };
  const askAi = () => {
    navigate(`/ai-assistant?q=${encodeURIComponent('班级周报')}`);
  };

  // 趋势卡无数据时用 AI 引导面板替代空图
  const trendEmptyGuide =
    activeView === 'mine'
      ? '该周期内暂无我的记录，参与签到、作业或活动后，AI 会在这里解读你的表现变化。'
      : effectiveTrendKey === 'fee'
        ? '该周期内暂无班费收支记录，记一笔账后，AI 会在这里解读收支变化。'
        : effectiveTrendKey === 'homework'
          ? '该周期内暂无作业数据，布置作业后，AI 会在这里解读提交率变化与异常日期。'
          : effectiveTrendKey === 'activity'
            ? '该周期内暂无活动数据，组织活动后，AI 会在这里解读参与率变化。'
            : '该周期内暂无签到数据，发布一次签到后，AI 会在这里解读出勤变化与异常日期。';
  const trendQuickAction =
    activeView === 'mine' || !isCommittee
      ? null
      : effectiveTrendKey === 'homework'
        ? { label: '去布置作业', path: '/publish-homework' }
        : effectiveTrendKey === 'activity'
          ? { label: '去组织活动', path: '/publish-activity' }
          : effectiveTrendKey === 'attendance'
            ? { label: '去发布签到', path: '/publish-attendance' }
            : { label: '查看班费', path: '/finance-report' };

  const trendConfig = useMemo(() => {
    if (!data) return null;
    if (effectiveTrendKey === 'fee') {
      const points = data.trends.fee;
      const labels = points.map((point) => point.date);
      const income = points.map((point) => Number(point.value?.income || 0));
      const expense = points.map((point) => Number(point.value?.expense || 0));
      const maxValue = Math.max(...income, ...expense, 1);
      const incomeTotal = income.reduce((sum, value) => sum + value, 0);
      const expenseTotal = expense.reduce((sum, value) => sum + value, 0);
      return {
        labels,
        series: [
          { name: '收入', color: '#2F9E86', values: income, suffix: '元' },
          { name: '支出', color: '#EF4444', values: expense, suffix: '元' },
        ] as ChartSeries[],
        scaleMax: maxValue,
        axisLabels: [
          `¥${formatMoney(maxValue)}`,
          `¥${formatMoney(Math.round(maxValue / 2))}`,
          '¥0',
        ] as [string, string, string],
        hasData: incomeTotal > 0 || expenseTotal > 0,
        emptyText: '该周期内暂无班费收支记录',
        summary: `收入 ¥${formatMoney(incomeTotal)} · 支出 ¥${formatMoney(expenseTotal)}`,
      };
    }

    const key = effectiveTrendKey;
    const meta = RATE_TREND_META[key];
    const classPoints = data.trends[key];
    const labels = classPoints.map((point) => point.date);
    const classValues = classPoints.map((point) => point.value);

    if (activeView === 'mine') {
      const myValues = data.myTrends
        ? data.myTrends[key].map((point) => point.value)
        : labels.map(() => null);
      const myValid = myValues.filter((value): value is number => value !== null);
      const classValid = classValues.filter((value): value is number => value !== null);
      const myAverage =
        myValid.length > 0
          ? myValid.reduce((sum, value) => sum + value, 0) / myValid.length
          : 0;
      const classAverage =
        classValid.length > 0
          ? classValid.reduce((sum, value) => sum + value, 0) / classValid.length
          : null;
      return {
        labels,
        series: [
          { name: '我', color: meta.color, values: myValues, suffix: '%' },
          { name: '班级均值', color: '#94A3B8', values: classValues, suffix: '%' },
        ] as ChartSeries[],
        scaleMax: 100,
        axisLabels: ['100%', '50%', '0%'] as [string, string, string],
        hasData: myValid.length > 0,
        emptyText: '该周期内暂无我的记录',
        summary:
          myValid.length > 0
            ? `我的平均 ${formatPercent(myAverage)}${
                classAverage !== null ? ` · 班级平均 ${formatPercent(classAverage)}` : ''
              }`
            : '本周期暂无我的记录',
      };
    }

    const valid = classValues.filter((value): value is number => value !== null);
    const average =
      valid.length > 0 ? valid.reduce((sum, value) => sum + value, 0) / valid.length : 0;
    return {
      labels,
      series: [
        {
          name: meta.name,
          color: meta.color,
          values: classValues,
          suffix: '%',
        },
      ] as ChartSeries[],
      scaleMax: 100,
      axisLabels: ['100%', '50%', '0%'] as [string, string, string],
      hasData: valid.length > 0,
      emptyText: meta.empty,
      summary:
        valid.length > 0
          ? `平均 ${formatPercent(average)} · 最高 ${formatPercent(Math.max(...valid))} · 最低 ${formatPercent(Math.min(...valid))}`
          : '暂无数据',
    };
  }, [data, effectiveTrendKey, activeView]);

  const ded = viewScore?.deductions ?? null;
  const detailRows = [
    {
      label: '考勤',
      desc: ded
        ? `缺勤 ${ded.attendance.absent} 人次 × 0.5 + 迟到 ${ded.attendance.late} 人次 × 0.2`
        : '本周期暂无签到记录',
      points: ded?.attendance.points ?? 0,
      cap: ded?.attendance.cap ?? 30,
    },
    {
      label: '作业',
      desc: ded
        ? `未交 ${ded.homework.notSubmitted} 份 × 0.5 + 迟交 ${ded.homework.late} 份 × 0.2`
        : '本周期暂无作业记录',
      points: ded?.homework.points ?? 0,
      cap: ded?.homework.cap ?? 30,
    },
    {
      label: '活动',
      desc: '仅强制活动计入考核，未报名不扣分',
      points: ded?.activity.points ?? 0,
      cap: ded?.activity.cap ?? 15,
    },
  ];
  const bonusRows = viewScore?.bonus
    ? [
        { label: '全勤', points: viewScore.bonus.perfectAttendance },
        { label: '作业全部按时提交', points: viewScore.bonus.homeworkStreak },
        { label: '强制活动全部参与', points: viewScore.bonus.activityActive },
      ].filter((row) => row.points > 0)
    : [];
  const bonusTotal = viewScore?.bonus?.total ?? 0;

  const headerRight = (
    <button
      type="button"
      onClick={() => setHelpOpen(true)}
      className={cn(
        'pointer-events-auto flex h-8 items-center gap-1 rounded-lg border px-2.5 transition-colors active:opacity-70',
        darkInk
          ? 'border-[#E2E8F0] bg-white/70 text-[#334155]'
          : 'border-white/40 bg-white/20 text-white'
      )}
    >
      <CircleHelp className="h-3.5 w-3.5" strokeWidth={2} />
      <span className="whitespace-nowrap font-body text-[11px] font-medium">指标说明</span>
    </button>
  );

  const rangeLabel = RANGE_OPTIONS.find((option) => option.value === range)?.label ?? '';

  return (
    <PhoneFrame scrollerRef={scrollerRef}>
      <div className="relative flex min-h-full w-full flex-col bg-white">
        {/* 固定顶栏：sticky + h-0 不占内容空间，内部向下溢出显示 */}
        <header ref={headerRef} className="pointer-events-none sticky top-0 z-30 h-0">
          <div
            ref={barRef}
            className="relative w-full"
            style={{
              paddingTop: isNative ? 'var(--safe-top, env(safe-area-inset-top, 0px))' : undefined,
            }}
          >
            {/* 顶栏底色：alpha 由滚动进度驱动；底部一段渐隐，磨砂随之淡出，避免与封面形成硬边 */}
            <div
              ref={barBgRef}
              className="absolute inset-0"
              style={{
                backgroundColor: 'rgba(255, 255, 255, var(--bar-a, 0))',
                maskImage: 'linear-gradient(180deg, #000 0%, #000 76%, transparent 100%)',
                WebkitMaskImage: 'linear-gradient(180deg, #000 0%, #000 76%, transparent 100%)',
              }}
            />
            {/* 收尾补实：封面即将滚完时铺满，内容不会从底边透出 */}
            <div
              className="pointer-events-none absolute inset-0"
              style={{ backgroundColor: 'rgba(255, 255, 255, var(--solid-a, 0))' }}
            />
            {/* 封面上方的压暗遮罩：保证状态栏与顶栏按钮的白字始终可读 */}
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-[160px] transition-opacity duration-300"
              style={{
                opacity: darkInk ? 0 : 1,
                background:
                  'linear-gradient(180deg, rgba(4,24,52,0.46) 0%, rgba(4,24,52,0.20) 52%, rgba(4,24,52,0) 100%)',
              }}
            />
            <StatusBar light={!darkInk} />
            <div className="relative flex h-[56px] items-center justify-end px-5">
              {/* 标题：p > 0.7 后淡入，与滚走的封面大标题交接 */}
              <div
                className="pointer-events-none absolute inset-x-0 text-center text-[17px] font-semibold tracking-[0.5px] text-[#0F172A]"
                style={{ opacity: 'var(--title-a, 0)' }}
              >
                数据看板
              </div>
              {headerRight}
            </div>
          </div>
        </header>

        {/* 封面：随内容自然滚出（不接管滚动，纯 CSS 位移） */}
        <div
          ref={coverRef}
          aria-hidden
          className="pointer-events-none absolute left-0 top-0 z-0 w-full overflow-hidden rounded-b-[22px] shadow-[0_10px_24px_-12px_rgba(15,110,200,0.55)]"
          style={{
            height: COVER_H,
            backgroundImage:
              'linear-gradient(152deg, #3D93FF 0%, #0B66FF 52%, #0043BC 100%)',
          }}
        >
          <div className="pointer-events-none absolute -right-[40px] -top-[48px] h-[150px] w-[150px] rounded-full bg-white/[0.14]" />
          <TrendingUp
            className="pointer-events-none absolute right-[12px] top-[42px] h-[104px] w-[104px] text-white/[0.22]"
            strokeWidth={1.5}
          />
          <div
            className="absolute inset-0"
            style={{
              background: 'linear-gradient(180deg, rgba(3,14,32,0) 52%, rgba(3,14,32,0.40) 100%)',
            }}
          />
          {/* 标题块：底边留出 52px = 首卡上浮 32px + 20px 间距 */}
          <div className="absolute inset-x-0 bottom-[52px] px-5">
            <div className="font-heading text-[28px] font-bold leading-[1.2] tracking-[1px] text-white">
              数据看板
            </div>
            <div className="mt-[5px] text-[12px] tracking-[0.4px] text-white/75">
              {[rangeLabel, user?.className].filter(Boolean).join(' · ') || '班级数据一目了然'}
            </div>
          </div>
        </div>
        {/* 流内占位：让正文从封面下方开始，封面本身由绝对定位层绘制 */}
        <div className="shrink-0" style={{ height: COVER_H }} aria-hidden />

        <main className="relative z-10 flex w-full flex-1 flex-col px-5 pb-[calc(20px+env(safe-area-inset-bottom))]">
          {!classId ? (
            <div className="flex min-h-[420px] flex-col items-center justify-center gap-4 pt-4 text-center">
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-[#EDF1FD]">
            <School className="h-8 w-8 text-[#0062FF]" strokeWidth={1.6} />
          </div>
          <div className="font-body text-[15px] font-semibold text-[#1E293B]">还没有加入班级</div>
          <div className="font-body text-[12px] text-[#94A3B8]">加入班级后即可查看考勤、作业、活动与班费数据</div>
          <button
            type="button"
            onClick={() => navigate('/join-class', { state: { from: location.pathname } })}
            className="mt-1 rounded-lg px-5 py-2.5 font-body text-[13px] font-semibold text-white"
            style={{ backgroundColor: ACCENT }}
          >
            去加入班级
          </button>
        </div>
      ) : !data || !viewScore || !trendConfig ? (
        loading ? (
          <div className="flex flex-col gap-3">
            <div className="-mt-8 h-[178px] animate-pulse rounded-2xl bg-[#F1F5F9]" />
            <div className="grid grid-cols-2 gap-3">
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="h-[152px] animate-pulse rounded-2xl bg-[#F1F5F9]" />
              ))}
            </div>
            <div className="h-[236px] animate-pulse rounded-2xl bg-[#F1F5F9]" />
          </div>
        ) : (
          <div className="flex min-h-[420px] flex-col items-center justify-center gap-3 pt-4 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#F1F5F9]">
              <RefreshCw className="h-6 w-6 text-[#94A3B8]" strokeWidth={1.8} />
            </div>
            <div className="font-body text-[14px] font-semibold text-[#1E293B]">数据加载失败</div>
            <div className="font-body text-[12px] text-[#94A3B8]">请检查网络后重试</div>
            <button
              type="button"
              onClick={() => setReloadKey((key) => key + 1)}
              className="mt-1 rounded-lg px-4 py-2 font-body text-[13px] font-semibold text-white"
              style={{ backgroundColor: ACCENT }}
            >
              重新加载
            </button>
          </div>
        )
      ) : (
        <div className="flex w-full flex-col gap-3">
          {sampleMode ? (
            <div className="-mt-8 flex w-full items-center justify-between gap-2 rounded-2xl border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-3 shadow-[0_12px_30px_-18px_rgba(15,23,42,0.45)]">
              <div className="flex min-w-0 items-start gap-2">
                <Eye className="mt-[2px] h-4 w-4 shrink-0 text-[#B45309]" strokeWidth={2} />
                <div className="min-w-0">
                  <div className="font-body text-[12px] font-semibold text-[#92400E]">
                    示例数据 · 非本班真实数据
                  </div>
                  <div className="mt-0.5 font-body text-[10px] leading-relaxed text-[#B45309]">
                    仅用于预览看板与分析效果，正式汇报请以真实班级数据为准
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={handleExitSample}
                className="shrink-0 rounded-lg border border-[#FCD34D] bg-white px-2.5 py-1.5 font-body text-[11px] font-medium text-[#92400E] active:opacity-70"
              >
                退出示例
              </button>
            </div>
          ) : autoFallback ? (
            <div className="-mt-8 flex w-full items-center justify-between gap-2 rounded-2xl border border-[#C7D7FF] bg-[#F5F8FF] px-3.5 py-3 shadow-[0_12px_30px_-18px_rgba(15,23,42,0.45)]">
              <div className="flex min-w-0 items-center gap-2">
                <Info className="h-4 w-4 shrink-0 text-[#1565D8]" strokeWidth={2} />
                <span className="font-body text-[11.5px] leading-relaxed text-[#334155]">
                  近 7 天暂无记录，已自动切换为近 30 天
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAutoFallback(false)}
                className="shrink-0 rounded-lg border border-[#C7D7FF] bg-white px-2.5 py-1.5 font-body text-[11px] font-medium text-[#1565D8] active:opacity-70"
              >
                知道了
              </button>
            </div>
          ) : null}
          {/* 综合表现 */}
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25 }}
            className={cn(
              'relative w-full rounded-2xl border border-[#EDF1F7] bg-white p-4 shadow-[0_12px_30px_-18px_rgba(15,23,42,0.45)]',
              !sampleMode && !autoFallback && '-mt-8',
            )}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="font-body text-[11px] text-[#64748B]">
                    {activeView === 'class' ? '班级综合表现' : '我的综合表现'}
                  </span>
                  {loading ? (
                    <RefreshCw
                      className="h-3 w-3 animate-spin text-[#94A3B8]"
                      strokeWidth={2}
                      aria-label="正在刷新"
                    />
                  ) : null}
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="font-data text-[32px] font-bold leading-none text-[#0F172A]">
                    {viewScore.score}
                  </span>
                  <span className="font-body text-[12px] text-[#94A3B8]">/ 100</span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <span
                    className="rounded-full px-2 py-[3px] font-body text-[10px] font-semibold"
                    style={{
                      color: viewScore.grade.color,
                      backgroundColor: `${viewScore.grade.color}14`,
                    }}
                  >
                    {viewScore.grade.text}
                  </span>
                  <span className="font-body text-[10px] text-[#94A3B8]">
                    {viewScore.delta === null
                      ? '暂无上期对比'
                      : `较上期 ${viewScore.delta >= 0 ? '+' : ''}${viewScore.delta} 分`}
                  </span>
                </div>
                {viewScore.rankText ? (
                  <div className="mt-1.5 flex items-center gap-1 font-body text-[10px] text-[#64748B]">
                    <Trophy className="h-3 w-3" style={{ color: '#F59E0B' }} strokeWidth={2} />
                    {viewScore.rankText}
                  </div>
                ) : null}
                {viewScore.sampleNote ? (
                  <div className="mt-1 font-body text-[10px] text-[#B45309]">
                    {viewScore.sampleNote}
                  </div>
                ) : null}
              </div>

              <div className="relative flex h-[84px] w-[84px] shrink-0 items-center justify-center">
                <svg viewBox="0 0 100 100" className="absolute inset-0 h-full w-full">
                  <circle cx="50" cy="50" r="42" fill="none" stroke="#EEF2F8" strokeWidth="8" />
                  <circle
                    cx="50"
                    cy="50"
                    r="42"
                    fill="none"
                    stroke={viewScore.grade.color}
                    strokeWidth="8"
                    strokeLinecap="round"
                    strokeDasharray={`${Math.min(Math.max(viewScore.score, 0), 100) * 2.639} 263.9`}
                    transform="rotate(-90 50 50)"
                    className="transition-all duration-700 ease-out"
                  />
                </svg>
                <div className="relative flex flex-col items-center">
                  <span className="font-data text-[18px] font-bold leading-none" style={{ color: viewScore.grade.color }}>
                    {viewScore.score}
                  </span>
                  <span className="mt-0.5 font-body text-[9px] text-[#94A3B8]">综合分</span>
                </div>
              </div>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-[#F8FAFC] p-1">
              {(
                [
                  { key: 'class', label: '班级数据' },
                  { key: 'mine', label: '我的数据' },
                ] as const
              ).map((tab) => {
                const active = activeView === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setView(tab.key)}
                    className={`rounded-lg py-1.5 font-body text-[11px] transition-colors ${
                      active
                        ? 'bg-white font-semibold text-[#0F172A] shadow-[0_1px_4px_rgba(15,23,42,0.08)]'
                        : 'text-[#64748B]'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-[#F8FAFC] p-1">
              {RANGE_OPTIONS.map((option) => {
                const active = range === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => handleRangeSelect(option.value)}
                    className={`rounded-lg py-1.5 font-body text-[11px] transition-colors ${
                      active
                        ? 'bg-white font-semibold text-[#0F172A] shadow-[0_1px_4px_rgba(15,23,42,0.08)]'
                        : 'text-[#64748B]'
                    }`}
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>

            <div className="mt-2.5 flex items-center justify-between font-body text-[10px] text-[#94A3B8]">
              <span className="flex items-center gap-1">
                <CalendarDays className="h-3 w-3" strokeWidth={1.8} />
                {data.period.startTime} 至 {data.period.endTime}
              </span>
              <span className="flex items-center gap-1">
                <Users className="h-3 w-3" strokeWidth={1.8} />
                {data.memberCount} 名成员
              </span>
            </div>

            <button
              type="button"
              onClick={() => setDetailOpen(true)}
              className="mt-2.5 flex w-full items-center justify-between rounded-xl bg-[#F8FAFC] px-3 py-2 active:opacity-70"
            >
              <span className="flex items-center gap-1.5 font-body text-[11px] font-medium text-[#334155]">
                <ListChecks className="h-3.5 w-3.5" style={{ color: ACCENT }} strokeWidth={2} />
                扣分明细
              </span>
              <span className="flex items-center gap-1 font-data text-[11px] text-[#64748B]">
                {viewScore.deductions ? `-${viewScore.deductions.total} 分` : '—'}
                {viewScore.bonus && viewScore.bonus.total > 0
                  ? ` · 加 ${viewScore.bonus.total} 分`
                  : ''}
                <ChevronRight className="h-3 w-3" strokeWidth={2} />
              </span>
            </button>
          </motion.div>

          {/* 核心指标 */}
          {activeView === 'class' ? (
            <div className="grid grid-cols-2 gap-3">
              <MetricCard
                icon={CalendarDays}
                label="考勤签到率"
                value={formatPercent(data.metrics.attendance.rate)}
                detail={
                  data.metrics.attendance.expected > 0
                    ? `${data.metrics.attendance.present}/${data.metrics.attendance.expected} 人次 · ${data.metrics.attendance.sessions} 次签到`
                    : `近 ${data.range} 天暂无签到，按基线 100% 计`
                }
                progress={data.metrics.attendance.rate}
                status={rateStatus(data.metrics.attendance.rate, true)}
                delta={
                  data.metrics.attendance.expected > 0
                    ? data.previous.attendanceRate === null
                      ? null
                      : Math.round((data.metrics.attendance.rate - data.previous.attendanceRate) * 10) / 10
                    : null
                }
                accent={ACCENT}
                onOpen={() => navigate('/attendance-report')}
              />
              <MetricCard
                icon={BookOpen}
                label="作业提交率"
                value={formatPercent(data.metrics.homework.rate)}
                detail={
                  data.metrics.homework.expected > 0
                    ? `${data.metrics.homework.submitted}/${data.metrics.homework.expected} 份 · ${data.metrics.homework.totalHomeworks} 次作业`
                    : `近 ${data.range} 天暂无作业，按基线 100% 计`
                }
                progress={data.metrics.homework.rate}
                status={rateStatus(data.metrics.homework.rate, true)}
                delta={
                  data.metrics.homework.expected > 0
                    ? data.previous.homeworkSubmitRate === null
                      ? null
                      : Math.round((data.metrics.homework.rate - data.previous.homeworkSubmitRate) * 10) / 10
                    : null
                }
                accent="#F97316"
                onOpen={() => navigate('/homework-list')}
              />
              <MetricCard
                icon={Users}
                label="活动参与率"
                value={formatPercent(data.metrics.activity.rate)}
                detail={
                  data.metrics.activity.expected > 0
                    ? `${data.metrics.activity.participated}/${data.metrics.activity.expected} 人次 · ${data.metrics.activity.totalActivities} 场活动`
                    : `近 ${data.range} 天暂无活动，按基线 100% 计`
                }
                progress={data.metrics.activity.rate}
                status={rateStatus(data.metrics.activity.rate, true)}
                delta={
                  data.metrics.activity.expected > 0
                    ? data.previous.activityParticipationRate === null
                      ? null
                      : Math.round((data.metrics.activity.rate - data.previous.activityParticipationRate) * 10) / 10
                    : null
                }
                accent="#7C3AED"
                onOpen={() => navigate('/activity-list')}
              />
              <MetricCard
                icon={Wallet}
                label="班费结余"
                value={`¥${formatMoney(data.metrics.fee.balance)}`}
                detail={
                  data.metrics.fee.income > 0 ||
                  data.metrics.fee.expense > 0 ||
                  data.metrics.fee.balance !== 0
                    ? `近 ${data.range} 天收 ¥${formatMoney(data.metrics.fee.income)} · 支 ¥${formatMoney(data.metrics.fee.expense)}`
                    : `近 ${data.range} 天暂无收支记录`
                }
                status={
                  data.metrics.fee.income === 0 &&
                  data.metrics.fee.expense === 0 &&
                  data.metrics.fee.balance === 0
                    ? { text: '暂无数据', color: '#64748B', bg: '#F1F5F9' }
                    : data.metrics.fee.balance < 0
                      ? { text: '已超支', color: '#DC2626', bg: '#FEE2E2' }
                      : data.metrics.fee.balance < 100
                        ? { text: '偏低', color: '#B45309', bg: '#FEF3C7' }
                        : { text: '正常', color: '#16A34A', bg: '#DCFCE7' }
                }
                accent="#2F9E86"
                onOpen={() => navigate('/finance-report')}
              />
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <MetricCard
                icon={CalendarDays}
                label="我的出勤率"
                value={formatPercent(myRates?.attendance ?? 100)}
                detail={
                  myCounts && myCounts.attendance.expected > 0
                    ? `${myCounts.attendance.present}/${myCounts.attendance.expected} 人次 · 班级 ${formatPercent(classRates?.attendance ?? 100)}`
                    : '暂无签到，按基线 100% 计'
                }
                progress={myRates?.attendance ?? 100}
                status={rateStatus(myRates?.attendance ?? 100, true)}
                delta={
                  myCounts &&
                  myCounts.attendance.expected > 0 &&
                  myRates?.attendance != null &&
                  classRates
                    ? Math.round((myRates.attendance - classRates.attendance) * 10) / 10
                    : null
                }
                deltaLabel="对比班级"
                accent={ACCENT}
                onOpen={() => navigate('/attendance-report')}
              />
              <MetricCard
                icon={BookOpen}
                label="我的作业"
                value={formatPercent(myRates?.homework ?? 100)}
                detail={
                  myCounts && myCounts.homework.expected > 0
                    ? `${myCounts.homework.expected - myCounts.homework.missing}/${myCounts.homework.expected} 份 · 缺交 ${myCounts.homework.missing} 份`
                    : '暂无作业，按基线 100% 计'
                }
                progress={myRates?.homework ?? 100}
                status={rateStatus(myRates?.homework ?? 100, true)}
                delta={
                  myCounts &&
                  myCounts.homework.expected > 0 &&
                  myRates?.homework != null &&
                  classRates
                    ? Math.round((myRates.homework - classRates.homework) * 10) / 10
                    : null
                }
                deltaLabel="对比班级"
                accent="#F97316"
                onOpen={() => navigate('/homework-list')}
              />
              <MetricCard
                icon={Users}
                label="我的活动参与"
                value={formatPercent(myRates?.activity ?? 100)}
                detail={
                  myCounts && myCounts.activity.mandatoryExpected > 0
                    ? `${myCounts.activity.participated}/${myCounts.activity.expected} 人次 · 强制 ${myCounts.activity.mandatoryParticipated}/${myCounts.activity.mandatoryExpected}`
                    : myCounts && myCounts.activity.expected > 0
                      ? `${myCounts.activity.participated}/${myCounts.activity.expected} 人次 · 无强制活动`
                      : '暂无活动，按基线 100% 计'
                }
                progress={myRates?.activity ?? 100}
                status={rateStatus(myRates?.activity ?? 100, true)}
                delta={
                  myCounts &&
                  myCounts.activity.expected > 0 &&
                  myRates?.activity != null &&
                  classRates
                    ? Math.round((myRates.activity - classRates.activity) * 10) / 10
                    : null
                }
                deltaLabel="对比班级"
                accent="#7C3AED"
                onOpen={() => navigate('/activity-list')}
              />
              <MetricCard
                icon={Trophy}
                label="班级排名"
                value={data.myScore ? `第 ${data.myScore.rank} 名` : '第 1 名'}
                detail={
                  data.myScore
                    ? `共 ${data.myScore.total} 人 · 我的综合分 ${data.myScore.score ?? 100} 分`
                    : '按综合分排序'
                }
                status={
                  (data.myScore?.rank ?? 1) <=
                  Math.max(1, Math.ceil((data.myScore?.total ?? 1) * 0.3))
                    ? { text: '名列前茅', color: '#B45309', bg: '#FEF3C7' }
                    : { text: '继续加油', color: '#1565D8', bg: '#E8F0FF' }
                }
                hint="按综合分排序"
                accent="#F59E0B"
                onOpen={() => setDetailOpen(true)}
              />
            </div>
          )}

          {/* 趋势分析 */}
          <div className="w-full rounded-2xl border border-[#EDF1F7] bg-white p-4 shadow-[0_6px_18px_-12px_rgba(15,23,42,0.25)]">
            <div className="flex items-start justify-between">
              <div>
                <div className="font-heading text-[15px] font-semibold text-[#0F172A]">趋势分析</div>
                <div className="mt-0.5 font-body text-[10px] text-[#94A3B8]">
                  点击图表可查看每日数据
                </div>
              </div>
              {activeView === 'class' && classEmpty ? (
                <button
                  type="button"
                  onClick={handleEnterSample}
                  className="flex items-center gap-1 rounded-lg border border-dashed border-[#C7D7FF] bg-[#F5F8FF] px-2 py-1 font-body text-[10px] font-medium text-[#1565D8] active:opacity-70"
                >
                  <Eye className="h-3 w-3" strokeWidth={2} />
                  预览示例看板
                </button>
              ) : null}
            </div>

            <div
              className={`mt-2.5 grid ${
                activeView === 'class' ? 'grid-cols-4' : 'grid-cols-3'
              } gap-0.5 rounded-lg bg-[#F8FAFC] p-0.5`}
            >
              {TREND_TABS.filter((tab) => activeView === 'class' || tab.key !== 'fee').map(
                (tab) => {
                  const active = effectiveTrendKey === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setTrendKey(tab.key)}
                      className={`rounded-md py-1 font-body text-[10px] transition-colors ${
                        active
                          ? 'bg-white font-semibold text-[#0F172A] shadow-[0_1px_3px_rgba(15,23,42,0.1)]'
                          : 'text-[#64748B]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                },
              )}
            </div>

            {trendConfig.hasData ? (
              <>
                <div className="mt-3" key={`${effectiveTrendKey}-${range}-${activeView}`}>
                  <TrendChart
                    labels={trendConfig.labels}
                    series={trendConfig.series}
                    scaleMax={trendConfig.scaleMax}
                    axisLabels={trendConfig.axisLabels}
                    hasData={trendConfig.hasData}
                    emptyText={trendConfig.emptyText}
                  />
                </div>

                <div className="mt-3 flex items-center justify-between border-t border-[#F1F5F9] pt-2.5">
                  <span className="font-body text-[10px] text-[#64748B]">{trendConfig.summary}</span>
                  {trendConfig.series.length > 1 ? (
                    <div className="flex items-center gap-2">
                      {trendConfig.series.map((item) => (
                        <span key={item.name} className="flex items-center gap-1 font-body text-[9px] text-[#64748B]">
                          <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: item.color }} />
                          {item.name}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
              </>
            ) : (
              /* 该指标无数据：用 AI 引导面板替代空图，避免第一眼全是空盒子 */
              <div className="mt-3 rounded-xl bg-gradient-to-br from-[#EEF4FF] via-[#F7FAFF] to-[#EEF8F4] p-3.5">
                <div className="flex items-start gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white shadow-[0_2px_8px_-2px_rgba(15,23,42,0.15)]">
                    <Sparkles className="h-4 w-4" style={{ color: ACCENT }} strokeWidth={2} />
                  </span>
                  <div className="min-w-0">
                    <div className="font-body text-[12px] font-semibold text-[#0F172A]">AI 趋势解读</div>
                    <div className="mt-1 font-body text-[11px] leading-relaxed text-[#475569]">
                      {trendEmptyGuide}
                    </div>
                  </div>
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  {trendQuickAction ? (
                    <button
                      type="button"
                      onClick={() => navigate(trendQuickAction.path)}
                      className="rounded-lg px-2.5 py-1.5 font-body text-[11px] font-semibold text-white active:opacity-80"
                      style={{ backgroundColor: ACCENT }}
                    >
                      {trendQuickAction.label}
                    </button>
                  ) : null}
                  {activeView === 'class' && classEmpty ? (
                    <button
                      type="button"
                      onClick={handleEnterSample}
                      className="rounded-lg border border-[#C7D7FF] bg-white px-2.5 py-1.5 font-body text-[11px] font-medium text-[#1565D8] active:opacity-70"
                    >
                      预览示例看板
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={askAi}
                    className="flex items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 font-body text-[11px] font-medium text-[#334155] active:opacity-70"
                  >
                    <MessageCircle className="h-3 w-3" strokeWidth={2} />
                    问 AI
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* 成员排行：仅班委可查看班级排行 */}
          {isCommittee && activeView === 'class' ? (
            <div className="w-full rounded-2xl border border-[#EDF1F7] bg-white p-4 shadow-[0_6px_18px_-12px_rgba(15,23,42,0.25)]">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <Trophy className="h-4 w-4" style={{ color: '#F59E0B' }} strokeWidth={2} />
                <span className="font-heading text-[15px] font-semibold text-[#0F172A]">成员排行</span>
              </div>
              <button
                type="button"
                onClick={() => navigate('/member-list')}
                className="flex items-center gap-0.5 font-body text-[10px] text-[#64748B] active:opacity-70"
              >
                全部成员
                <ChevronRight className="h-3 w-3" strokeWidth={2} />
              </button>
            </div>

            {rankingPreview.items.length === 0 ? (
              <div className="mt-3 rounded-xl bg-[#F8FAFC] p-4 text-center font-body text-[11px] leading-relaxed text-[#94A3B8]">
                本周期暂无成员参与记录
                <br />
                发布签到或作业后，这里会自动生成班级排行
              </div>
            ) : (
              <div className="mt-1.5 flex flex-col">
                {rankingPreview.items.slice(0, 5).map((item) => (
                  <RankingRow key={item.userId} item={item} isMe={item.userId === user?.id} />
                ))}
                {rankingPreview.me &&
                !rankingPreview.items
                  .slice(0, 5)
                  .some((item) => item.userId === user?.id) ? (
                  <>
                    <div className="my-1 border-t border-dashed border-[#E2E8F0]" />
                    <RankingRow item={rankingPreview.me} isMe />
                  </>
                ) : null}
              </div>
            )}

            <div className="mt-2 rounded-lg bg-[#F8FAFC] px-2.5 py-2 font-body text-[10px] leading-relaxed text-[#94A3B8]">
              按个人综合分（100 − 扣分 + 加分）排序；暂无记录时全员按 100 分并列展示；
              普通成员仅可查看本人数据。
            </div>
            </div>
          ) : null}

          {/* AI 解读（与数据洞察合并：发现 + 行动） */}
          <div className="w-full rounded-2xl border border-[#EDF1F7] bg-white p-4 shadow-[0_6px_18px_-12px_rgba(15,23,42,0.25)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Sparkles className="h-4 w-4" style={{ color: ACCENT }} strokeWidth={2} />
                <span className="font-heading text-[15px] font-semibold text-[#0F172A]">AI 解读</span>
              </div>
              <span
                className={cn(
                  'flex items-center gap-1 rounded-full px-2 py-0.5 font-body text-[9px] font-medium',
                  sampleMode
                    ? 'bg-[#FEF3C7] text-[#B45309]'
                    : usingAiInsight
                      ? 'bg-[#E8F0FF] text-[#1565D8]'
                      : 'bg-[#F1F5F9] text-[#64748B]',
                )}
              >
                {aiInsightLoading && viewHasData && !sampleMode ? (
                  <RefreshCw className="h-2.5 w-2.5 animate-spin" strokeWidth={2} />
                ) : null}
                {insightBadge}
              </span>
            </div>
            <div className="mt-3 flex flex-col gap-2">
              {insightList.map((item, idx) => {
                const meta = TONE_META[item.tone];
                const InsightIcon = meta.icon;
                const action = insightActionTarget(item.actionKey, activeView);
                return (
                  <div
                    key={`${item.title}-${idx}`}
                    className="flex items-start gap-2.5 rounded-xl bg-[#F8FAFC] p-2.5"
                  >
                    <span
                      className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                      style={{ backgroundColor: meta.bg }}
                    >
                      <InsightIcon className="h-3.5 w-3.5" style={{ color: meta.color }} strokeWidth={2} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-body text-[12px] font-semibold text-[#0F172A]">{item.title}</div>
                      <div className="mt-0.5 font-body text-[10px] leading-relaxed text-[#64748B]">
                        {item.desc}
                      </div>
                      {action ? (
                        <button
                          type="button"
                          onClick={() => navigate(action.path)}
                          className="mt-1.5 inline-flex items-center gap-0.5 rounded-lg bg-white px-2 py-1 font-body text-[10px] font-medium text-[#1565D8] shadow-[0_1px_3px_rgba(15,23,42,0.08)] active:opacity-70"
                        >
                          {action.label}
                          <ChevronRight className="h-3 w-3" strokeWidth={2} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
            <button
              type="button"
              onClick={askAi}
              className="mt-2.5 flex w-full items-center justify-between rounded-xl bg-[#F5F8FF] px-3 py-2 active:opacity-70"
            >
              <span className="flex items-center gap-1.5 font-body text-[11px] font-medium text-[#1565D8]">
                <MessageCircle className="h-3.5 w-3.5" strokeWidth={2} />
                问 AI 助手：帮我分析班级周报
              </span>
              <ChevronRight className="h-3.5 w-3.5 text-[#1565D8]" strokeWidth={2} />
            </button>
          </div>

          {/* 报表入口 */}
          <div className="flex w-full flex-col gap-2 pb-2">
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => navigate('/semester-report')}
                className="flex h-[46px] items-center justify-center gap-1.5 rounded-xl font-body text-[13px] font-semibold text-white shadow-[0_8px_20px_-10px_#0062FF99] active:opacity-80"
                style={{ backgroundColor: ACCENT }}
              >
                <BarChart3 className="h-4 w-4" strokeWidth={2} />
                生成学期报表
              </button>
              <button
                type="button"
                onClick={() => navigate('/class-archive')}
                className="flex h-[46px] items-center justify-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white font-body text-[13px] font-semibold text-[#334155] active:bg-[#F8FAFC]"
              >
                班级档案
                <ChevronRight className="h-4 w-4" strokeWidth={2} />
              </button>
            </div>
            <div className="text-center font-body text-[10px] text-[#94A3B8]">
              学期报表覆盖整个学期，不受上方统计范围影响 · 支持导出 Excel / PDF
            </div>
          </div>
        </div>
      )}
        </main>
      </div>

      {/* 指标说明 */}
      <BottomSheet
        open={helpOpen}
        onClose={() => setHelpOpen(false)}
        title="指标说明"
        maxHeight="78vh"
      >
        <div className="flex flex-col gap-2.5 px-5 pb-[max(24px,env(safe-area-inset-bottom))]">
          {HELP_ROWS.map((row) => (
            <div key={row.title}>
              <div className="font-body text-[12px] font-semibold text-[#0F172A]">{row.title}</div>
              <div className="mt-0.5 font-body text-[11px] leading-relaxed text-[#64748B]">
                {row.desc}
              </div>
            </div>
          ))}
          <div className="mt-1.5 rounded-xl bg-[#F8FAFC] p-3 font-body text-[10px] leading-relaxed text-[#94A3B8]">
            统计周期为近 {data?.range ?? range} 天（含今天）。数据每 5 分钟自动刷新一次，
            签到、提交作业或记账后稍等片刻即可看到变化。
          </div>
        </div>
      </BottomSheet>

      {/* 扣分明细 */}
      <BottomSheet
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title={activeView === 'class' ? '班级扣分明细' : '我的扣分明细'}
        maxHeight="78vh"
      >
        <div className="flex flex-col gap-3 px-5 pb-[max(24px,env(safe-area-inset-bottom))]">
          <div className="rounded-xl bg-[#F8FAFC] px-3 py-2">
            <div className="flex items-center justify-between font-body text-[11px]">
              <span className="text-[#64748B]">基线分</span>
              <span className="font-data text-[12px] font-semibold text-[#0F172A]">100 分</span>
            </div>
          </div>

          <div className="flex flex-col gap-2">
            {detailRows.map((row) => (
              <div key={row.label} className="rounded-xl border border-[#EDF1F7] p-3">
                <div className="flex items-center justify-between">
                  <span className="font-body text-[12px] font-semibold text-[#0F172A]">
                    {row.label}
                  </span>
                  <span
                    className={`font-data text-[12px] font-semibold ${
                      row.points > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'
                    }`}
                  >
                    {row.points > 0 ? `-${row.points} 分` : '0 分'}
                  </span>
                </div>
                <div className="mt-1 font-body text-[10px] leading-relaxed text-[#64748B]">
                  {row.desc}
                </div>
                <div className="mt-1 font-body text-[9px] text-[#94A3B8]">
                  单项封顶 {row.cap} 分
                </div>
              </div>
            ))}
          </div>

          {bonusRows.length > 0 ? (
            <div className="rounded-xl border border-[#DCFCE7] bg-[#F0FDF4] p-3">
              <div className="flex items-center justify-between">
                <span className="font-body text-[12px] font-semibold text-[#166534]">
                  个人加分
                </span>
                <span className="font-data text-[12px] font-semibold text-[#16A34A]">
                  +{bonusTotal} 分
                </span>
              </div>
              <div className="mt-1.5 flex flex-col gap-1">
                {bonusRows.map((row) => (
                  <div
                    key={row.label}
                    className="flex items-center justify-between font-body text-[10px] text-[#166534]"
                  >
                    <span>{row.label}</span>
                    <span className="font-data">+{row.points}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="rounded-xl bg-[#F8FAFC] px-3 py-2.5">
            <div className="flex items-center justify-between font-body text-[11px]">
              <span className="text-[#64748B]">已扣分</span>
              <span className="font-data text-[12px] font-semibold text-[#DC2626]">
                -{ded?.total ?? 0} 分
              </span>
            </div>
            <div className="mt-1 flex items-center justify-between font-body text-[11px]">
              <span className="text-[#64748B]">加分</span>
              <span className="font-data text-[12px] font-semibold text-[#16A34A]">
                +{bonusTotal} 分
              </span>
            </div>
            <div className="mt-1.5 flex items-center justify-between border-t border-[#E2E8F0] pt-1.5 font-body text-[11px]">
              <span className="font-semibold text-[#0F172A]">综合分</span>
              <span className="font-data text-[14px] font-bold text-[#0F172A]">
                {viewScore?.score ?? '--'}
              </span>
            </div>
          </div>

          <div className="rounded-xl bg-[#F8FAFC] p-3 font-body text-[10px] leading-relaxed text-[#94A3B8]">
            {activeView === 'class'
              ? '班级分按全班考勤与作业记录汇总后扣分，考勤、作业各封顶 30 分；活动未报名不扣分。'
              : '个人分在扣分基础上叠加全勤、作业与强制活动加分，最高 100 分；已批准请假不计入考勤。'}
          </div>
        </div>
      </BottomSheet>
    </PhoneFrame>
  );
}
