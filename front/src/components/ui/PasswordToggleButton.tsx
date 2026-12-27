import { Eye, EyeOff } from 'lucide-react';

interface PasswordToggleButtonProps {
  visible: boolean;
  onToggle: () => void;
  /** 无障碍文案里的字段名，如「新密码」 */
  label?: string;
}

/**
 * 密码显示/隐藏切换按钮：用图标 + 文字胶囊区分两种状态，点击后样式有明显变化。
 */
export default function PasswordToggleButton({
  visible,
  onToggle,
  label = '密码',
}: PasswordToggleButtonProps) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-label={visible ? `隐藏${label}` : `显示${label}`}
      aria-pressed={visible}
      className={`box-border flex h-8 shrink-0 items-center gap-[4px] rounded-full px-[10px] transition-colors active:scale-95 ${
        visible ? 'bg-[#E8F1FF] text-[#0062FF]' : 'bg-[#F3F4F6] text-[#6B7280]'
      }`}
    >
      {visible ? (
        <EyeOff className="h-4 w-4 shrink-0" strokeWidth={2} />
      ) : (
        <Eye className="h-4 w-4 shrink-0" strokeWidth={2} />
      )}
      <span className="font-body text-[12px] font-medium [white-space:nowrap]">
        {visible ? '隐藏' : '显示'}
      </span>
    </button>
  );
}
