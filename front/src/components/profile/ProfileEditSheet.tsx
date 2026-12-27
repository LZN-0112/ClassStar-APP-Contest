import BottomSheet from '@/components/ui/BottomSheet';
import { useCurrentUser } from '@/hooks/useCurrentUser';
import { api } from '@/lib/api';
import { compressImage } from '@/lib/image';
import { Camera, ChevronRight, Edit3, Hash, Image } from 'lucide-react';
import { useState, type ChangeEvent } from 'react';
import { toast } from 'sonner';

interface ProfileEditSheetProps {
  open: boolean;
  onClose: () => void;
}

type EditingField = 'name' | 'studentId' | null;

/**
 * 编辑资料弹窗（「我的」页与设置页共用）：
 * 姓名、学号走 PUT /settings/profile；头像、背景图压缩后上传，仅保存文件 URL。
 */
export default function ProfileEditSheet({ open, onClose }: ProfileEditSheetProps) {
  const { user } = useCurrentUser();
  const [editingField, setEditingField] = useState<EditingField>(null);
  const [name, setName] = useState('');
  const [studentId, setStudentId] = useState('');
  const [saving, setSaving] = useState(false);

  const displayName = user?.name || '未登录';
  const displayStudentId = user?.studentId || '未设置';
  // 加入过已导入名单的班级：学号由班委从名单维护，本人不可自行修改（与后端校验口径一致）
  const studentIdLocked = !!user?.hasRosterClass;

  const close = () => {
    setEditingField(null);
    onClose();
  };

  const finish = (message: string) => {
    toast.success(message);
    setEditingField(null);
    onClose();
    window.location.reload();
  };

  const handleSaveName = async () => {
    const value = name.trim();
    if (value.length < 2) {
      toast.error('姓名至少需要2个字符');
      return;
    }
    setSaving(true);
    try {
      await api.put('/settings/profile', { name: value });
      finish('姓名修改成功');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '修改失败');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveStudentId = async () => {
    const value = studentId.trim();
    if (!value) {
      toast.error('学号不能为空');
      return;
    }
    if (value.length > 30) {
      toast.error('学号长度需在 1-30 位之间');
      return;
    }
    setSaving(true);
    try {
      await api.put('/settings/profile', { studentId: value });
      finish('学号修改成功');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '修改失败');
    } finally {
      setSaving(false);
    }
  };

  const handleImageUpload = (field: 'avatar' | 'backgroundImage') => async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      toast.error('请选择图片文件');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('图片大小不能超过5MB');
      return;
    }

    setSaving(true);
    try {
      // 先压缩再上传，避免原图过大导致上传卡顿、刷新后加载慢
      const blob = await compressImage(
        file,
        field === 'avatar'
          ? { maxWidth: 256, maxHeight: 256, square: true, quality: 0.8 }
          : { maxWidth: 1080, maxHeight: 1920, quality: 0.78 },
      );
      const formData = new FormData();
      formData.append('file', new File([blob], `${field}.jpg`, { type: 'image/jpeg' }));
      const path = field === 'avatar' ? '/settings/profile/avatar' : '/settings/profile/background';
      await api.post(path, formData, { headers: { 'Content-Type': 'multipart/form-data' } });
      finish(field === 'avatar' ? '头像修改成功' : '背景图修改成功');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '上传失败，请重试');
      setSaving(false);
    }
  };

  const save = editingField === 'studentId' ? handleSaveStudentId : handleSaveName;

  return (
    <BottomSheet
      open={open}
      onClose={close}
      title="编辑资料"
      locked={saving}
      footer={
        editingField ? (
          <div className="flex gap-3">
            <button
              type="button"
              onClick={close}
              className="h-[48px] flex-1 rounded-[14px] bg-[#F2F5F9] font-body text-[15px]/[normal] font-semibold text-[#475569] active:opacity-80 disabled:opacity-50"
              disabled={saving}
            >
              取消
            </button>
            <button
              type="button"
              onClick={save}
              className="h-[48px] flex-1 rounded-[14px] bg-[linear-gradient(180deg,#2E7DFF_0%,#0062FF_100%)] font-body text-[15px]/[normal] font-semibold text-white shadow-[0_10px_20px_rgba(0,98,255,0.24)] active:opacity-90 disabled:opacity-50"
              disabled={saving}
            >
              {saving ? '保存中...' : '保存'}
            </button>
          </div>
        ) : undefined
      }
    >
      {!editingField && (
        <div className="flex flex-col gap-3 px-5 pb-2">
          <button
            type="button"
            onClick={() => {
              setName(displayName);
              setEditingField('name');
            }}
            className="flex items-center gap-3 rounded-[14px] border border-[#E5E7EB] p-4 text-left transition-colors active:bg-[#F7F9FC]"
          >
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#DBEAFE]">
              <Edit3 className="h-5 w-5 text-[#2563EB]" />
            </div>
            <div className="flex-1">
              <div className="text-[14px] font-semibold text-[#1A1A1A]">修改姓名</div>
              <div className="text-[12px] text-[#9CA3AF]">当前: {displayName}</div>
            </div>
            <ChevronRight className="h-5 w-5 text-[#9CA3AF]" />
          </button>

          {studentIdLocked ? (
            <div className="flex items-center gap-3 rounded-[14px] border border-[#E5E7EB] bg-[#F9FAFB] p-4">
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F3F4F6]">
                <Hash className="h-5 w-5 text-[#9CA3AF]" />
              </div>
              <div className="flex-1">
                <div className="text-[14px] font-semibold text-[#1A1A1A]">学号</div>
                <div className="text-[12px] leading-[1.5] text-[#9CA3AF]">
                  当前: {displayStudentId} · 学号以班级名单为准，如有误请联系班委
                </div>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setStudentId(user?.studentId ?? '');
                setEditingField('studentId');
              }}
              className="flex items-center gap-3 rounded-[14px] border border-[#E5E7EB] p-4 text-left transition-colors active:bg-[#F7F9FC]"
            >
              <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#FFF7ED]">
                <Hash className="h-5 w-5 text-[#EA580C]" />
              </div>
              <div className="flex-1">
                <div className="text-[14px] font-semibold text-[#1A1A1A]">修改学号</div>
                <div className="text-[12px] text-[#9CA3AF]">当前: {displayStudentId}</div>
              </div>
              <ChevronRight className="h-5 w-5 text-[#9CA3AF]" />
            </button>
          )}

          <label className="flex cursor-pointer items-center gap-3 rounded-[14px] border border-[#E5E7EB] p-4 text-left transition-colors active:bg-[#F7F9FC]">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#DCFCE7]">
              <Camera className="h-5 w-5 text-[#16A34A]" />
            </div>
            <div className="flex-1">
              <div className="text-[14px] font-semibold text-[#1A1A1A]">更换头像</div>
              <div className="text-[12px] text-[#9CA3AF]">点击选择图片</div>
            </div>
            <ChevronRight className="h-5 w-5 text-[#9CA3AF]" />
            <input
              type="file"
              accept="image/*"
              onChange={handleImageUpload('avatar')}
              className="hidden"
              disabled={saving}
            />
          </label>

          <label className="flex cursor-pointer items-center gap-3 rounded-[14px] border border-[#E5E7EB] p-4 text-left transition-colors active:bg-[#F7F9FC]">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#F3E8FF]">
              <Image className="h-5 w-5 text-[#9333EA]" />
            </div>
            <div className="flex-1">
              <div className="text-[14px] font-semibold text-[#1A1A1A]">更换背景图</div>
              <div className="text-[12px] text-[#9CA3AF]">点击选择图片</div>
            </div>
            <ChevronRight className="h-5 w-5 text-[#9CA3AF]" />
            <input
              type="file"
              accept="image/*"
              onChange={handleImageUpload('backgroundImage')}
              className="hidden"
              disabled={saving}
            />
          </label>
        </div>
      )}

      {editingField === 'name' && (
        <div className="flex flex-col gap-4 px-5 pb-2">
          <div>
            <label className="mb-2 block text-[13px] font-medium text-[#4B5563]">姓名</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="请输入姓名"
              className="w-full rounded-xl border border-[#E5E7EB] px-4 py-3 text-[14px] text-[#1A1A1A] focus:border-[#0062FF] focus:outline-none focus:ring-2 focus:ring-[#0062FF]/20"
              maxLength={50}
              autoFocus
            />
          </div>
        </div>
      )}

      {editingField === 'studentId' && (
        <div className="flex flex-col gap-4 px-5 pb-2">
          <div>
            <label className="mb-2 block text-[13px] font-medium text-[#4B5563]">学号</label>
            <input
              type="text"
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              placeholder="请输入学号"
              className="w-full rounded-xl border border-[#E5E7EB] px-4 py-3 text-[14px] text-[#1A1A1A] focus:border-[#0062FF] focus:outline-none focus:ring-2 focus:ring-[#0062FF]/20"
              maxLength={30}
              autoFocus
            />
            <p className="mt-2 text-[12px]/[1.6] text-[#9CA3AF]">
              学号需与班级名单一致，且不能与其他同学重复；修改后会同步更新班级成员名单。
            </p>
          </div>
        </div>
      )}
    </BottomSheet>
  );
}