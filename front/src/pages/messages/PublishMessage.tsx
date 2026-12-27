import { useMemo, useState } from 'react';
import { Bell, CalendarClock, ChevronDown, ChevronRight } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import PageLayout from '@/components/layout/PageLayout';
import DateTimePickerSheet, { formatDateTimeLabel } from '@/components/ui/DateTimePickerSheet';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { api } from '@/lib/api';
import { toast } from 'sonner';

type PublishMode = 'now' | 'scheduled';

function pad(n: number) {
  return String(n).padStart(2, '0');
}

/** 默认定时发布时间：次日 08:00 */
function buildDefaultScheduledAt() {
  const target = new Date();
  target.setDate(target.getDate() + 1);
  target.setHours(8, 0, 0, 0);
  return `${target.getFullYear()}-${pad(target.getMonth() + 1)}-${pad(target.getDate())}T${pad(target.getHours())}:${pad(target.getMinutes())}`;
}

export default function PublishMessage() {
  const navigate = useNavigate();
  const { user, loading: userLoading } = useCurrentUser();
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({
    title: '',
    content: '',
    ackDeadline: '',
    scheduledAt: '',
  });
  const [requireAck, setRequireAck] = useState(true);
  const [publishMode, setPublishMode] = useState<PublishMode>('now');
  const [moreOpen, setMoreOpen] = useState(false);
  const [picker, setPicker] = useState<'scheduled' | 'ackDeadline' | null>(null);

  const classId = user?.classId;

  const handleChange = (key: keyof typeof form, value: string) => {
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const moreSummary = useMemo(() => {
    if (!requireAck) return '不开启签收';
    if (form.ackDeadline) return '已开签收 · 设了截止';
    return '已开签收';
  }, [requireAck, form.ackDeadline]);

  const validate = () => {
    if (!form.title.trim()) {
      toast.error('请输入通知标题');
      return false;
    }
    if (!form.content.trim()) {
      toast.error('请输入通知内容');
      return false;
    }
    if (publishMode === 'scheduled') {
      if (!form.scheduledAt) {
        toast.error('请选择定时发布时间');
        return false;
      }
      if (new Date(form.scheduledAt).getTime() <= Date.now()) {
        toast.error('定时发布时间需晚于当前时间');
        return false;
      }
    }
    return true;
  };

  const handlePublish = async () => {
    if (!validate() || loading || !classId) return;
    setLoading(true);
    const isScheduled = publishMode === 'scheduled';
    try {
      await api.post(`/classes/${classId}/messages`, {
        type: 'notice',
        title: form.title.trim(),
        content: form.content.trim(),
        requireAck,
        status: 'published',
        ackDeadline: requireAck && form.ackDeadline ? new Date(form.ackDeadline).toISOString() : undefined,
        scheduledAt: isScheduled ? new Date(form.scheduledAt).toISOString() : undefined,
      });
      toast.success(isScheduled ? `已定时，将于 ${formatDateTimeLabel(form.scheduledAt)} 发布` : '发布成功');
      navigate('/messages', { replace: true });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '发布失败，请稍后重试');
    } finally {
      setLoading(false);
    }
  };

  const canPublish = user?.roleLevel === 'owner' || user?.roleLevel === 'admin';

  // 前端入口兜底：非管理员直接提示，避免填写完表单后提交才被后端拒绝
  if (!userLoading && user && !canPublish) {
    return (
      <PageLayout
        title="发布通知"
        variant="a"
        decor={<Bell className="h-[120px] w-[120px] text-white" strokeWidth={1.5} />}
      >
        <div className="flex flex-1 flex-col items-center justify-center gap-4">
          <div className="font-body text-[14px] text-[#4B5563]">仅班级管理员可发布通知</div>
          <button
            type="button"
            onClick={() => navigate('/messages', { replace: true })}
            className="h-[40px] rounded-lg bg-[#0062FF] px-4 font-body text-[14px] font-semibold text-white active:opacity-80"
          >
            返回消息中心
          </button>
        </div>
      </PageLayout>
    );
  }

  return (
    <>
    <PageLayout
      title="发布通知"
      variant="a"
      decor={<Bell className="h-[120px] w-[120px] text-white" strokeWidth={1.5} />}
    >
      <div className="flex min-h-full flex-1 flex-col gap-5">
        <div>
          <div className="mb-2 text-[11px] font-semibold text-[#6B7280]">通知标题</div>
          <div
            data-pencil-name="Title Input"
            className="box-border flex h-[56px] w-full shrink-0 flex-col justify-center rounded-xl border border-[#E2E8F0] bg-white px-4"
          >
            <input
              type="text"
              value={form.title}
              onChange={(e) => handleChange('title', e.target.value)}
              placeholder="请输入通知标题"
              maxLength={200}
              autoFocus
              className="w-full bg-transparent font-body text-[14px] font-medium text-[#1A1A1A] placeholder:text-[#94A3B8] outline-none"
            />
          </div>
        </div>

        <div>
          <div className="mb-2 text-[11px] font-semibold text-[#6B7280]">通知内容</div>
          <div
            data-pencil-name="Content Input"
            className="box-border flex h-[168px] w-full shrink-0 flex-col justify-start rounded-xl border border-[#E2E8F0] bg-white p-4"
          >
            <textarea
              value={form.content}
              onChange={(e) => handleChange('content', e.target.value)}
              placeholder="请写明具体时间、地点等安排，例如：明天下午 3 点在 302 教室召开班会，请准时参加..."
              rows={5}
              maxLength={5000}
              className="h-full w-full resize-none bg-transparent font-body text-[14px] font-medium text-[#1A1A1A] placeholder:text-[#94A3B8] outline-none"
            />
          </div>
        </div>

        <div>
          <div className="mb-2 text-[11px] font-semibold text-[#6B7280]">发布方式</div>
          <div className="flex w-full gap-2">
            {(
              [
                { key: 'now', label: '立即发布' },
                { key: 'scheduled', label: '定时发布' },
              ] as const
            ).map((option) => {
              const active = publishMode === option.key;
              return (
                <button
                  key={option.key}
                  type="button"
                  onClick={() => {
                    setPublishMode(option.key);
                    if (option.key === 'scheduled' && !form.scheduledAt) {
                      handleChange('scheduledAt', buildDefaultScheduledAt());
                    }
                  }}
                  className={`flex-1 rounded-xl border py-[10px] font-body text-[12px] font-semibold transition-colors ${
                    active
                      ? 'border-[#0062FF] bg-[#EFF6FF] text-[#0062FF]'
                      : 'border-[#E2E8F0] bg-white text-[#64748B]'
                  }`}
                >
                  {option.label}
                </button>
              );
            })}
          </div>
          {publishMode === 'scheduled' && (
            <>
              <button
                type="button"
                onClick={() => setPicker('scheduled')}
                className="mt-2 flex h-[56px] w-full items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 text-left active:opacity-80"
              >
                <CalendarClock
                  className={`h-[18px] w-[18px] shrink-0 ${form.scheduledAt ? 'text-[#0062FF]' : 'text-[#94A3B8]'}`}
                  strokeWidth={2}
                />
                <span
                  className={`min-w-0 flex-1 truncate font-body text-[14px] font-medium ${
                    form.scheduledAt ? 'text-[#1A1A1A]' : 'text-[#94A3B8]'
                  }`}
                >
                  {form.scheduledAt ? formatDateTimeLabel(form.scheduledAt) : '选择发布时间'}
                </span>
                <ChevronRight className="h-[16px] w-[16px] shrink-0 text-[#CBD5E1]" strokeWidth={2} />
              </button>
              <div className="mt-2 text-[11px] text-[#94A3B8]">到点后自动发送给全班成员</div>
            </>
          )}
        </div>

        <div
          data-pencil-name="Options"
          className="box-border flex w-full flex-col rounded-lg border border-[#E5E7EB] bg-white px-4 shadow-soft"
        >
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-expanded={moreOpen}
            className="flex h-[52px] w-full items-center justify-between"
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="text-[14px]/[normal] font-body font-normal text-[#1A1A1A]">更多选项</span>
              <span className="truncate text-[11px]/[normal] font-body text-[#94A3B8]">{moreSummary}</span>
            </span>
            <ChevronDown
              className={`h-[16px] w-[16px] shrink-0 text-[#94A3B8] transition-transform ${
                moreOpen ? 'rotate-180' : ''
              }`}
              strokeWidth={2}
            />
          </button>

          {moreOpen && (
            <div className="flex flex-col border-t border-[#F1F5F9] pb-2 pt-1">
              <div className="flex h-[40px] w-full flex-row items-center justify-between">
                <div className="text-[14px]/[normal] font-body font-normal text-[#1A1A1A] [white-space:nowrap]">
                  开启签收确认
                </div>
                <button
                  type="button"
                  onClick={() => setRequireAck((v) => !v)}
                  className={`relative box-border h-[24px] w-[44px] shrink-0 rounded-full transition-colors ${
                    requireAck ? 'bg-[#0062FF]' : 'bg-[#E5E7EB]'
                  }`}
                  aria-label="开启签收确认"
                >
                  <span
                    className={`absolute top-[2px] h-[20px] w-[20px] rounded-full bg-white shadow-sm transition-all ${
                      requireAck ? 'left-[22px]' : 'left-[2px]'
                    }`}
                  />
                </button>
              </div>

              {requireAck && (
                <div className="flex h-[40px] w-full flex-row items-center justify-between">
                  <div className="text-[14px]/[normal] font-body font-normal text-[#1A1A1A] [white-space:nowrap]">
                    签收截止时间（可选）
                  </div>
                  <input
                    type="text"
                    readOnly
                    value={form.ackDeadline ? formatDateTimeLabel(form.ackDeadline) : '选择时间'}
                    onClick={() => setPicker('ackDeadline')}
                    className="box-border h-[32px] w-[150px] rounded-lg border border-[#E5E7EB] bg-white px-2 text-right text-[12px] text-[#1A1A1A] outline-none active:opacity-70"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <div data-pencil-name="Spacer" className="min-h-[20px] flex-1" />

        <button
          type="button"
          onClick={handlePublish}
          disabled={loading}
          data-pencil-name="Publish Button"
          className={`box-border flex h-[52px] w-full shrink-0 flex-col items-center justify-center rounded-xl shadow-[0px_4px_16px_0px_#0000001A] ${
            loading ? 'bg-[#93C5FD]' : 'bg-[#0062FF]'
          }`}
        >
          <div className="text-[16px]/[normal] box-border text-left font-body font-semibold text-white [white-space:nowrap]">
            {loading ? '发布中...' : publishMode === 'scheduled' ? '定时发布' : '立即发布'}
          </div>
        </button>
      </div>
    </PageLayout>

    {/* 定时发布时间 / 签收截止时间选择 */}
    <DateTimePickerSheet
      open={picker !== null}
      value={picker === 'ackDeadline' ? form.ackDeadline : form.scheduledAt}
      title={picker === 'ackDeadline' ? '选择签收截止时间' : '选择定时发布时间'}
      allowPast={picker === 'ackDeadline'}
      onClose={() => setPicker(null)}
      onConfirm={(next) => {
        handleChange(picker === 'ackDeadline' ? 'ackDeadline' : 'scheduledAt', next);
        setPicker(null);
      }}
    />
    </>
  );
}
