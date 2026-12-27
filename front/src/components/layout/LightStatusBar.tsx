import { useStatusBarStyle } from '@/hooks/useStatusBarStyle';

/**
 * 深色浮层（图片预览等）打开时临时把系统状态栏切为白色图标；
 * 浮层关闭卸载后由栈式 hook 自动恢复下层页面的样式。
 */
export default function LightStatusBar() {
  useStatusBarStyle(true);
  return null;
}
