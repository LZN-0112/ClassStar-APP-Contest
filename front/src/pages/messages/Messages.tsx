import PhoneFrame from '@/components/layout/PhoneFrame';
import StatusBar from '@/components/layout/StatusBar';
import type { LucideIcon } from 'lucide-react';
import {
  Bell,
  BellRing,
  CalendarCheck,
  CircleCheck,
  FileText,
  Inbox,
  Megaphone,
  Pin,
  Search,
  Ticket,
  Trash2,
  UserCheck,
  Wallet,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { useMarkMessagesRead } from '@/hooks/useMarkMessagesRead';
import { useStatusBarStyle } from '@/hooks/useStatusBarStyle';
import { api } from '@/lib/api';
import { isNative } from '@/lib/capacitor';
import { cn } from '@/lib/utils';
import BackButton from '@/components/navigation/BackButton';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { toast } from 'sonner';

/**
 * 封面标题区上方需要让开的顶栏高度：
 * 真机 = 系统状态栏 + 顶栏；网页 = 模拟状态栏(62) + 顶栏
 * 用占位撑开而不是写死封面高度，避免状态栏较高的机型上标题被返回按钮压住
 */
const HEADER_SPACE = isNative
  ? 'calc(var(--safe-top, env(safe-area-inset-top, 0px)) + 56px)'
  : '118px';

function clamp01(v: number) {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

interface MessageItem {
  id: string;
  type: string;
  title: string;
  content: string;
  isRead: boolean;
  requireAck: boolean;
  status: string;
  /** 定时通知的计划发布时间，仅定时发布的通知有值 */
  scheduledAt?: string | null;
  createdAt: string;
  publisher?: { id: string; name: string; avatar?: string };
  ackDeadline?: string | null;
  isAcked?: boolean;
  ackCount?: number;
  /** 有值表示由作业/活动等业务对象自动生成，不提供删除 */
  sourceType?: string | null;
}

/** 左滑动作区宽度：置顶 60 + 删除 60 */
const ACTION_WIDTH = 60;
const SWIPE_THRESHOLD = 80;

/** 系统自动生成、不允许删除的消息类型 */
const PRIVATE_MESSAGE_TYPES = [
  'activity_result',
  'activity_start',
  'deadline_reminder',
  'homework_urge',
  'homework_rejected',
  'attendance_result',
  'random_draw_result',
];

type FilterKey = 'all' | 'unread' | 'todo';

interface TypeStyle {
  label: string;
  icon: LucideIcon;
  bg: string;
  color: string;
}

const typeStyles: Record<string, TypeStyle> = {
  notice: { label: '通知', icon: Bell, bg: 'bg-[#DBEAFE]', color: 'text-[#2563EB]' },
  reminder: { label: '催办', icon: BellRing, bg: 'bg-[#FFEDD5]', color: 'text-[#EA580C]' },
  important: { label: '重要', icon: Bell, bg: 'bg-[#FEE2E2]', color: 'text-[#DC2626]' },
  homework: { label: '作业', icon: FileText, bg: 'bg-[#DBEAFE]', color: 'text-[#1986E6]' },
  activity: { label: '活动', icon: CalendarCheck, bg: 'bg-[#DCFCE7]', color: 'text-[#16A34A]' },
  activity_result: { label: '报名结果', icon: CalendarCheck, bg: 'bg-[#DCFCE7]', color: 'text-[#16A34A]' },
  activity_start: { label: '活动提醒', icon: BellRing, bg: 'bg-[#FFEDD5]', color: 'text-[#EA580C]' },
  deadline_reminder: { label: '截止提醒', icon: BellRing, bg: 'bg-[#FFEDD5]', color: 'text-[#EA580C]' },
  homework_urge: { label: '作业催交', icon: BellRing, bg: 'bg-[#FFEDD5]', color: 'text-[#EA580C]' },
  vote: { label: '投票', icon: CircleCheck, bg: 'bg-[#FEF3C7]', color: 'text-[#D97706]' },
  attendance: { label: '考勤', icon: UserCheck, bg: 'bg-[#E0F2FE]', color: 'text-[#0284C7]' },
  random_draw: { label: '抽签', icon: Ticket, bg: 'bg-[#F3E8FF]', color: 'text-[#9333EA]' },
  fee: { label: '班费', icon: Wallet, bg: 'bg-[#DCFCE7]', color: 'text-[#16A34A]' },
};

const fallbackStyle: TypeStyle = {
  label: '消息',
  icon: Inbox,
  bg: 'bg-[#F3F4F6]',
  color: 'text-[#4B5563]',
};

function formatTime(iso: string) {
  const date = new Date(iso);
  const now = new Date();
  const diff = now.getTime() - date.getTime();
  const minutes = Math.floor(diff / 60000);
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return minutes + '分钟前';
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return hours + '小时前';
  const days = Math.floor(hours / 24);
  if (days < 7) return days + '天前';
  return date.getMonth() + 1 + '月' + date.getDate() + '日';
}

/** 列表按“今天 / 昨天 / 更早”分组，保持接口返回的时间倒序 */
function dayLabel(iso: string) {
  const date = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const time = date.getTime();
  if (time >= startOfToday) return '今天';
  if (time >= startOfToday - 24 * 60 * 60 * 1000) return '昨天';
  return '更早';
}

/** 签收倒计时，仅对设置了截止时间的签收通知展示 */
function deadlineText(deadline?: string | null) {
  if (!deadline) return null;
  const diff = new Date(deadline).getTime() - Date.now();
  if (diff <= 0) return '已截止';
  const hours = Math.floor(diff / 3600000);
  if (hours < 1) return `${Math.max(1, Math.floor(diff / 60000))} 分钟后截止`;
  if (hours < 24) return `${hours} 小时后截止`;
  return `${Math.floor(hours / 24)} 天后截止`;
}

/** 定时通知的计划发布时间文案：今天/明天 08:00 发布 */
function scheduleText(iso?: string | null) {
  if (!iso) return null;
  const date = new Date(iso);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dayDiff = Math.round(
    (new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime() -
      startOfToday.getTime()) /
      86400000,
  );
  const hm = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  if (dayDiff === 0) return `今天 ${hm} 发布`;
  if (dayDiff === 1) return `明天 ${hm} 发布`;
  return `${date.getMonth() + 1}月${date.getDate()}日 ${hm} 发布`;
}

function statusBadge(message: MessageItem) {
  // 定时通知优先展示「定时发布」，到点发布后再走签收/已结束等状态
  if (message.status === 'scheduled') {
    return { text: '定时发布', cls: 'bg-[#EEF2FF] text-[#4F46E5]' };
  }
  if (message.requireAck) {
    if (message.isAcked) return { text: '已签收', cls: 'bg-[#ECFDF5] text-[#059669]' };
    if (message.ackDeadline && new Date(message.ackDeadline).getTime() <= Date.now()) {
      return { text: '已截止', cls: 'bg-[#F3F4F6] text-[#6B7280]' };
    }
    return { text: '待签收', cls: 'bg-[#FFF7ED] text-[#EA580C]' };
  }
  if (message.status === 'ended') return { text: '已结束', cls: 'bg-[#F3F4F6] text-[#6B7280]' };
  if (
    message.type !== 'notice' &&
    message.type !== 'reminder' &&
    message.type !== 'deadline_reminder'
  ) {
    return { text: '动态', cls: 'bg-[#EFF6FF] text-[#2563EB]' };
  }
  return null;
}

function SkeletonCard() {
  return (
    <div className="w-full animate-pulse rounded-[16px] border border-[#EEF0F3] bg-white p-3.5">
      <div className="flex gap-3">
        <div className="h-10 w-10 shrink-0 rounded-xl bg-[#EEF1F5]" />
        <div className="flex-1">
          <div className="h-4 w-2/3 rounded bg-[#EEF1F5]" />
          <div className="mt-2 h-3 w-full rounded bg-[#F3F5F8]" />
          <div className="mt-2 h-2.5 w-1/3 rounded bg-[#F3F5F8]" />
        </div>
      </div>
    </div>
  );
}

export default function Messages() {
  const navigate = useNavigate();
  const { user, loading: userLoading } = useCurrentUser();
  // 仅班委（创建者/管理员）可以发通知，与后端 AdminOrOwner 权限保持一致
  const canPublish = user?.roleLevel === 'owner' || user?.roleLevel === 'admin';
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [memberCount, setMemberCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [filter, setFilter] = useState<FilterKey>('all');
  const [keyword, setKeyword] = useState('');
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(new Set());
  const [, setSwipedId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<MessageItem | null>(null);
  const [deleting, setDeleting] = useState(false);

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

  const classId = user?.classId;

  /* ---------- 置顶：本地偏好，与待办一致 ---------- */
  useEffect(() => {
    if (!classId) {
      setPinnedIds(new Set());
      return;
    }
    try {
      const saved = localStorage.getItem(`message-pinned-${classId}`);
      setPinnedIds(new Set<string>(saved ? JSON.parse(saved) : []));
    } catch {
      setPinnedIds(new Set());
    }
  }, [classId]);

  const canDeleteMessage = (message: MessageItem) =>
    canPublish && !message.sourceType && !PRIVATE_MESSAGE_TYPES.includes(message.type);

  const getActionWidth = (message: MessageItem) =>
    ACTION_WIDTH + (canDeleteMessage(message) ? ACTION_WIDTH : 0);

  const handleTogglePin = (id: string) => {
    setPinnedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
        toast.success('已取消置顶');
      } else {
        next.add(id);
        toast.success('已置顶');
      }
      if (classId) {
        localStorage.setItem(`message-pinned-${classId}`, JSON.stringify([...next]));
      }
      return next;
    });
    setSwipedId(null);
    const el = document.getElementById(`mc-${id}`);
    if (el) {
      el.style.transition = '';
      el.style.transform = 'translateX(0)';
    }
  };

  const handleDeleteMessage = async () => {
    if (!pendingDelete || !classId || deleting) return;
    setDeleting(true);
    try {
      await api.delete(`/classes/${classId}/messages/${pendingDelete.id}`);
      setMessages((prev) => prev.filter((m) => m.id !== pendingDelete.id));
      setPinnedIds((prev) => {
        if (!prev.has(pendingDelete.id)) return prev;
        const next = new Set(prev);
        next.delete(pendingDelete.id);
        localStorage.setItem(`message-pinned-${classId}`, JSON.stringify([...next]));
        return next;
      });
      toast.success(pendingDelete.status === 'scheduled' ? '已取消定时通知' : '已删除通知');
      setPendingDelete(null);
      setSwipedId(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '删除失败，请稍后重试');
    } finally {
      setDeleting(false);
    }
  };

  /* ---------- 左滑（触屏 + 鼠标通用） ---------- */
  const startX = useRef(0);
  const startY = useRef(0);
  const swiping = useRef(false);
  const locked = useRef<'h' | 'v' | null>(null);
  const activeId = useRef<string | null>(null);
  const activeWidth = useRef(ACTION_WIDTH);

  const getPoint = (e: MouseEvent | TouchEvent) => {
    if ('touches' in e && e.touches.length) return { x: e.touches[0].clientX, y: e.touches[0].clientY };
    if ('changedTouches' in e && e.changedTouches.length) {
      return { x: e.changedTouches[0].clientX, y: e.changedTouches[0].clientY };
    }
    return { x: (e as MouseEvent).clientX, y: (e as MouseEvent).clientY };
  };

  const beginSwipe = (clientX: number, clientY: number, id: string) => {
    const message = messages.find((m) => m.id === id);
    activeWidth.current = message ? getActionWidth(message) : ACTION_WIDTH;
    startX.current = clientX;
    startY.current = clientY;
    swiping.current = false;
    locked.current = null;
    activeId.current = id;
    setSwipedId((prev) => {
      if (prev && prev !== id) {
        const prevEl = document.getElementById(`mc-${prev}`);
        if (prevEl) {
          prevEl.style.transition = '';
          prevEl.style.transform = 'translateX(0)';
        }
      }
      return prev === id ? prev : null;
    });

    // 记录手势开始时卡片已展开的距离，向右拖动时据此收回
    const startEl = document.getElementById(`mc-${id}`);
    const startRect = startEl?.getBoundingClientRect();
    const startParentRect = startEl?.parentElement?.getBoundingClientRect();
    const startOffset = startRect && startParentRect ? startParentRect.left - startRect.left : 0;

    const handleMove = (e: MouseEvent | TouchEvent) => {
      if (!activeId.current) return;
      const { x, y } = getPoint(e);
      const dx = x - startX.current;
      const dy = y - startY.current;
      if (!locked.current && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
        locked.current = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
      }
      if (locked.current !== 'h') return;
      swiping.current = true;
      const el = document.getElementById(`mc-${activeId.current}`);
      if (!el) return;
      el.style.transition = 'none';
      const dragLimit = Math.max(activeWidth.current + 20, SWIPE_THRESHOLD + 40);
      el.style.transform = `translateX(${Math.min(0, Math.max(-dragLimit, -startOffset + dx))}px)`;
      e.preventDefault();
    };

    const handleUp = (e: MouseEvent | TouchEvent) => {
      const id = activeId.current;
      activeId.current = null;
      document.removeEventListener('mousemove', handleMove);
      document.removeEventListener('mouseup', handleUp);
      document.removeEventListener('touchmove', handleMove);
      document.removeEventListener('touchend', handleUp);
      if (!id) return;

      const el = document.getElementById(`mc-${id}`);
      if (!el) return;
      const { x, y } = getPoint(e);
      const dx = x - startX.current;
      const dy = y - startY.current;
      const tapped = !swiping.current && Math.abs(dx) < 8 && Math.abs(dy) < 8;

      const rect = el.getBoundingClientRect();
      const parentRect = el.parentElement?.getBoundingClientRect();
      const offset = parentRect ? parentRect.left - rect.left : 0;

      el.style.transition = '';
      if (tapped) {
        el.style.transform = 'translateX(0)';
        setSwipedId(null);
        if (offset < SWIPE_THRESHOLD) {
          navigate(`/message-detail/${id}`);
        }
      } else if (offset >= SWIPE_THRESHOLD) {
        el.style.transform = `translateX(-${activeWidth.current}px)`;
        setSwipedId(id);
      } else {
        el.style.transform = 'translateX(0)';
        setSwipedId(null);
      }
      swiping.current = false;
      locked.current = null;
      e.preventDefault();
    };

    document.addEventListener('mousemove', handleMove);
    document.addEventListener('mouseup', handleUp);
    document.addEventListener('touchmove', handleMove, { passive: false });
    document.addEventListener('touchend', handleUp);
  };

  const onMouseDown = (e: { clientX: number; clientY: number }, id: string) => {
    beginSwipe(e.clientX, e.clientY, id);
  };

  /* ---------- 原生 touchstart：WebView 里尽早接管横滑 ---------- */
  useEffect(() => {
    const container = document.getElementById('message-list-container');
    if (!container) return;

    const handleTouchStart = (e: TouchEvent) => {
      const target = e.target as HTMLElement;
      const card = target.closest('[data-message-id]') as HTMLElement | null;
      if (!card) return;
      const id = card.getAttribute('data-message-id');
      if (!id) return;
      // 不在 touchstart 阶段 preventDefault，避免阻断列表纵向滚动
      beginSwipe(e.touches[0].clientX, e.touches[0].clientY, id);
    };

    container.addEventListener('touchstart', handleTouchStart, { passive: false });
    return () => {
      container.removeEventListener('touchstart', handleTouchStart);
    };
  }, [messages, pinnedIds, filter, keyword]);

  useEffect(() => {
    // 等待用户数据加载完成
    if (userLoading) return;

    const fetchMessages = async () => {
      if (!classId) {
        setLoading(false);
        return;
      }
      setLoading(true);
      setLoadError(false);
      try {
        const res = await api.get(`/classes/${classId}/messages?pageSize=100`);
        const data = res.data.data || res.data;
        setMessages(data.list || []);
        setMemberCount(Number(data.memberCount) || 0);
      } catch (err) {
        setLoadError(true);
        toast.error(err instanceof Error ? err.message : '获取消息列表失败');
      } finally {
        setLoading(false);
      }
    };

    fetchMessages();
  }, [classId, userLoading, reloadKey]);

  // 列表停留 1 秒即视为已读：批量清除普通通知红点，未签收的签收类保留
  const handleMarked = useCallback((ids: string[]) => {
    const marked = new Set(ids);
    setMessages((prev) => prev.map((m) => (marked.has(m.id) ? { ...m, isRead: true } : m)));
  }, []);
  useMarkMessagesRead(classId, messages, handleMarked);

  /** 待我处理：要求签收且我还没签收的消息（定时通知尚未发布，不计入） */
  const todoCount = useMemo(
    () => messages.filter((m) => m.status !== 'scheduled' && m.requireAck && !m.isAcked).length,
    [messages],
  );
  const unreadCount = useMemo(() => messages.filter((m) => !m.isRead).length, [messages]);

  const filteredMessages = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return messages.filter((m) => {
      if (filter === 'unread' && m.isRead) return false;
      if (
        filter === 'todo' &&
        (m.status === 'scheduled' || !(m.requireAck && !m.isAcked))
      ) {
        return false;
      }
      if (!kw) return true;
      const publisher = m.publisher?.name || '';
      return `${m.title} ${m.content} ${publisher}`.toLowerCase().includes(kw);
    });
  }, [messages, filter, keyword]);

  const pinnedMessages = useMemo(
    () => filteredMessages.filter((m) => pinnedIds.has(m.id)),
    [filteredMessages, pinnedIds],
  );

  const groups = useMemo(() => {
    const order = ['今天', '昨天', '更早'];
    const map = new Map<string, MessageItem[]>();
    filteredMessages
      .filter((m) => !pinnedIds.has(m.id))
      .forEach((m) => {
        const label = dayLabel(m.createdAt);
        const list = map.get(label);
        if (list) list.push(m);
        else map.set(label, [m]);
      });
    return order
      .filter((label) => map.has(label))
      .map((label) => ({ label, items: map.get(label) as MessageItem[] }));
  }, [filteredMessages, pinnedIds]);

  const filters: Array<{ key: FilterKey; label: string; count: number }> = [
    { key: 'all', label: '全部', count: messages.length },
    { key: 'unread', label: '未读', count: unreadCount },
    { key: 'todo', label: '待我处理', count: todoCount },
  ];

  const emptyText = keyword.trim()
    ? '没有找到相关消息'
    : filter === 'todo'
      ? '所有事项都处理完了'
      : filter === 'unread'
        ? '没有未读消息'
        : '暂无消息';

  const coverSubtitle =
    loading || !classId
      ? '班级通知与动态'
      : `${messages.length} 条消息${unreadCount > 0 ? ` · ${unreadCount} 条未读` : ''}`;

  const renderMessageCard = (message: MessageItem) => {
    const style = typeStyles[message.type] || fallbackStyle;
    const Icon = style.icon;
    const isScheduled = message.status === 'scheduled';
    const badge = statusBadge(message);
    const deadline = isScheduled ? null : deadlineText(message.ackDeadline);
    const scheduledLabel = isScheduled ? scheduleText(message.scheduledAt) : null;
    const pinned = pinnedIds.has(message.id);
    const deletable = canDeleteMessage(message);
    const progress =
      !isScheduled && message.requireAck && memberCount > 0
        ? Math.min(100, Math.round(((message.ackCount || 0) / memberCount) * 100))
        : null;

    return (
      <div key={message.id} className="relative w-full overflow-hidden rounded-[16px]">
        {/* 左滑后露出的操作区 */}
        <div className="absolute inset-y-0 right-0 flex flex-row">
          <button
            type="button"
            onClick={() => handleTogglePin(message.id)}
            className="flex w-[60px] flex-col items-center justify-center gap-1 bg-[#2563EB] font-body text-[11px] font-medium text-white active:opacity-90"
          >
            <Pin className="h-[18px] w-[18px]" strokeWidth={2} />
            <span className="leading-tight">{pinned ? '取消置顶' : '置顶'}</span>
          </button>
          {deletable && (
            <button
              type="button"
              onClick={() => setPendingDelete(message)}
              className="flex w-[60px] flex-col items-center justify-center gap-1 bg-[#EF4444] font-body text-[11px] font-medium text-white active:opacity-90"
            >
              <Trash2 className="h-[18px] w-[18px]" strokeWidth={2} />
              <span className="leading-tight">{message.status === 'scheduled' ? '取消定时' : '删除'}</span>
            </button>
          )}
        </div>

        <div
          id={`mc-${message.id}`}
          data-message-id={message.id}
          onMouseDown={(e) => onMouseDown(e, message.id)}
          className={`relative box-border w-full cursor-pointer rounded-[16px] border p-3.5 shadow-[0px_2px_10px_0px_rgba(15,23,42,0.04)] ${
            message.isRead
              ? 'border-[#EEF0F3] bg-[#FFFFFF]'
              : 'border-[#DBEAFE] bg-[#F5F9FF]'
          }`}
        >
          <div className="flex flex-row gap-3">
            <div
              className={`box-border flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${style.bg}`}
            >
              <Icon className={`h-[20px] w-[20px] ${style.color}`} strokeWidth={2} />
            </div>

            <div className="min-w-0 flex-1">
              <div className="flex flex-row items-start gap-2">
                <div className="relative min-w-0 flex-1">
                  {/* 未读红点绝对定位，不占位，保证标题与正文/时间左对齐 */}
                  {!message.isRead && (
                    <span className="absolute -left-3 top-[6px] h-2 w-2 rounded-full bg-[#EF4444]" />
                  )}
                  <div
                    className={`min-w-0 truncate font-body text-[14px] ${
                      message.isRead
                        ? 'font-medium text-[#374151]'
                        : 'font-semibold text-[#111827]'
                    }`}
                  >
                    {message.title}
                  </div>
                </div>
                {pinned && (
                  <span className="shrink-0 rounded-full bg-[#EFF4FF] px-2 py-[3px] font-body text-[10px] font-medium text-[#0062FF]">
                    置顶
                  </span>
                )}
                {badge && (
                  <span
                    className={`shrink-0 rounded-full px-2 py-[3px] font-body text-[10px] font-medium ${badge.cls}`}
                  >
                    {badge.text}
                  </span>
                )}
              </div>

              <div className="mt-1 truncate font-body text-[12px] text-[#6B7280]">
                {message.content}
              </div>

              <div className="mt-2 flex min-w-0 flex-row items-center gap-1.5 font-body text-[11px] text-[#9CA3AF]">
                <span className="shrink-0 text-[#6B7280]">{style.label}</span>
                <span>·</span>
                <span className="truncate">{message.publisher?.name || '未知'}</span>
                <span>·</span>
                {scheduledLabel ? (
                  <span className="shrink-0 font-medium text-[#4F46E5]">{scheduledLabel}</span>
                ) : (
                  <span className="shrink-0">{formatTime(message.createdAt)}</span>
                )}
                {deadline && (
                  <>
                    <span>·</span>
                    <span className="shrink-0 text-[#EA580C]">{deadline}</span>
                  </>
                )}
              </div>

              {progress !== null && (
                <div className="mt-2 flex flex-row items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#E5E7EB]">
                    <div
                      className="h-full rounded-full bg-[#0062FF]"
                      style={{ width: `${progress}%` }}
                    />
                  </div>
                  <span className="shrink-0 font-data text-[10px] text-[#6B7280]">
                    已签 {message.ackCount || 0}/{memberCount}
                  </span>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <PhoneFrame className="bg-[#F5F7FA]" scrollerRef={scrollerRef}>
      <div className="relative flex min-h-full w-full flex-col bg-[#F5F7FA]">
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
                backgroundColor: 'rgba(245, 247, 250, var(--bar-a, 0))',
                maskImage: 'linear-gradient(180deg, #000 0%, #000 76%, transparent 100%)',
                WebkitMaskImage: 'linear-gradient(180deg, #000 0%, #000 76%, transparent 100%)',
              }}
            />
            {/* 收尾补实：封面即将滚完时铺满，内容不会从底边透出 */}
            <div
              className="pointer-events-none absolute inset-0"
              style={{ backgroundColor: 'rgba(245, 247, 250, var(--solid-a, 0))' }}
            />
            {/* 封面上方的压暗遮罩：保证状态栏白字始终可读 */}
            <div
              className="pointer-events-none absolute inset-x-0 top-0 h-[160px] transition-opacity duration-300"
              style={{
                opacity: darkInk ? 0 : 1,
                background:
                  'linear-gradient(180deg, rgba(4,24,52,0.46) 0%, rgba(4,24,52,0.20) 52%, rgba(4,24,52,0) 100%)',
              }}
            />
            <StatusBar light={!darkInk} />
            <div className="relative flex h-[56px] items-center justify-center px-5">
              <BackButton
                variant={darkInk ? 'light' : 'dark'}
                className={cn(
                  'pointer-events-auto absolute left-3.5 h-11 w-11 rounded-full border transition-colors duration-300 [&_svg]:h-7 [&_svg]:w-7',
                  darkInk
                    ? 'border-black/10 bg-transparent text-[#1A1F2C]'
                    : 'border-white/30 bg-white/[0.18] text-white backdrop-blur-sm'
                )}
              />
              {/* 标题：p > 0.7 后淡入，与滚走的封面大标题交接 */}
              <div
                className="text-[17px] font-semibold tracking-[0.5px] text-[#0F172A]"
                style={{ opacity: 'var(--title-a, 0)' }}
              >
                消息中心
              </div>
              {canPublish && (
                <button
                  type="button"
                  aria-label="发通知"
                  onClick={() => navigate('/publish-message')}
                  className={cn(
                    'pointer-events-auto absolute right-3.5 flex h-11 w-11 items-center justify-center rounded-full border transition-colors duration-300',
                    darkInk
                      ? 'border-black/10 bg-transparent text-[#1A1F2C]'
                      : 'border-white/30 bg-white/[0.18] text-white backdrop-blur-sm'
                  )}
                >
                  <Megaphone className="h-[22px] w-[22px]" strokeWidth={2.2} />
                </button>
              )}
            </div>
          </div>
        </header>

        {/* 封面：参与正常排版并随内容滚出，高度由内容撑开，不同状态栏高度下都不会压住标题 */}
        <div
          ref={coverRef}
          aria-hidden
          className="relative z-0 w-full overflow-hidden rounded-b-[22px] shadow-[0_10px_24px_-12px_rgba(15,110,200,0.55)]"
          style={{
            backgroundImage: 'linear-gradient(152deg, #3D93FF 0%, #0B66FF 52%, #0043BC 100%)',
          }}
        >
          <div className="pointer-events-none absolute -right-[40px] -top-[48px] h-[150px] w-[150px] rounded-full bg-white/[0.14]" />
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background: 'linear-gradient(180deg, rgba(3,14,32,0) 52%, rgba(3,14,32,0.40) 100%)',
            }}
          />
          {/* 让开顶栏 + 状态栏，避免返回按钮/发通知按钮压在大标题上 */}
          <div className="pointer-events-none" style={{ height: HEADER_SPACE }} />
          {/* 标题块：底边留出 46px = 搜索卡上浮 28px + 18px 间距 */}
          <div className="relative px-5 pb-[46px] pt-1.5">
            <div className="font-heading text-[24px] font-bold leading-[1.2] tracking-[1px] text-white">
              消息中心
            </div>
            <div className="mt-1 text-[11.5px] tracking-[0.4px] text-white/75">{coverSubtitle}</div>
          </div>
        </div>

        <main className="relative z-10 flex w-full flex-1 flex-col px-5 pb-[calc(20px+env(safe-area-inset-bottom))]">
          {/* 搜索 / 筛选：浮在封面上的一层白卡 */}
          <div className="-mt-7 w-full rounded-2xl border border-[#EDF1F7] bg-white p-3 shadow-[0_12px_30px_-18px_rgba(15,23,42,0.45)]">
            <div className="flex h-9 w-full items-center gap-2 rounded-xl bg-[#F3F4F6] px-3">
              <Search className="h-4 w-4 shrink-0 text-[#9CA3AF]" strokeWidth={2} />
              <input
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="搜索标题、内容或发布人"
                className="min-w-0 flex-1 bg-transparent font-body text-[13px] text-[#1A1A1A] outline-none placeholder:text-[#9CA3AF]"
              />
              {keyword && (
                <button
                  type="button"
                  aria-label="清空搜索"
                  className="shrink-0 text-[#9CA3AF] active:opacity-70"
                  onClick={() => setKeyword('')}
                >
                  <X className="h-4 w-4" strokeWidth={2} />
                </button>
              )}
            </div>

            <div className="mt-2.5 flex flex-row gap-2">
              {filters.map((item) => {
                const active = filter === item.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setFilter(item.key)}
                    className={`box-border h-7 shrink-0 flex flex-row items-center gap-1 rounded-full px-2.5 font-body text-[11.5px] font-medium transition-colors active:opacity-80 ${
                      active
                        ? 'bg-[#0062FF] text-[#FFFFFF]'
                        : 'border border-[#E5E7EB] bg-[#FFFFFF] text-[#4B5563]'
                    }`}
                  >
                    <span>{item.label}</span>
                    {item.count > 0 && (
                      <span
                        className={`font-data text-[11px] ${active ? 'text-[#FFFFFF]' : 'text-[#9CA3AF]'}`}
                      >
                        {item.count > 99 ? '99+' : item.count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 消息列表：跟随整页滚动 */}
          <div id="message-list-container" className="mt-3 flex w-full flex-1 flex-col">
          {loading ? (
            <div className="flex w-full flex-col gap-3">
              <SkeletonCard />
              <SkeletonCard />
              <SkeletonCard />
              <SkeletonCard />
            </div>
          ) : loadError ? (
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              className="w-full py-10 text-center font-body text-[14px] text-[#0062FF]"
            >
              加载失败，点击重试
            </button>
          ) : pinnedMessages.length === 0 && groups.length === 0 ? (
            <div className="flex w-full flex-col items-center gap-2 py-16">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[#EEF2F7]">
                <Inbox className="h-7 w-7 text-[#9CA3AF]" strokeWidth={1.6} />
              </div>
              <div className="font-body text-[14px] font-medium text-[#4B5563]">{emptyText}</div>
              {(keyword.trim() || filter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setKeyword('');
                    setFilter('all');
                  }}
                  className="mt-1 rounded-full bg-[#EFF4FF] px-4 py-1.5 font-body text-[12px] font-medium text-[#0062FF] active:opacity-80"
                >
                  查看全部消息
                </button>
              )}
            </div>
          ) : (
            <>
              {pinnedMessages.length > 0 && (
                <div className="mb-4 flex w-full flex-col gap-2">
                  <div className="flex flex-row items-center gap-1 px-1 font-body text-[12px] font-semibold text-[#6B7280]">
                    <Pin className="h-3 w-3 text-[#2563EB]" strokeWidth={2} />
                    置顶
                  </div>
                  {pinnedMessages.map(renderMessageCard)}
                </div>
              )}
              {groups.map((group) => (
                <div key={group.label} className="mb-4 flex w-full flex-col gap-2">
                  <div className="px-1 font-body text-[12px] font-semibold text-[#6B7280]">
                    {group.label}
                  </div>
                  {group.items.map(renderMessageCard)}
                </div>
              ))}
            </>
          )}
          </div>
        </main>
      </div>

      <ConfirmDialog
        open={!!pendingDelete}
        title={pendingDelete?.status === 'scheduled' ? '取消定时通知' : '删除通知'}
        description={
          pendingDelete?.status === 'scheduled'
            ? '取消后这条通知不会发送给班级成员，且无法恢复。'
            : '删除后全班成员都将看不到这条通知，且无法恢复。'
        }
        confirmText={pendingDelete?.status === 'scheduled' ? '取消定时' : '删除'}
        danger
        loading={deleting}
        onCancel={() => {
          if (!deleting) setPendingDelete(null);
        }}
        onConfirm={handleDeleteMessage}
      />
    </PhoneFrame>
  );
}