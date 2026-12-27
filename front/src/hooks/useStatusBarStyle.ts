import { useEffect, useRef, useState } from 'react';
import { setStatusBarStyle } from '@/lib/capacitor';

interface StatusBarEntry {
  id: symbol;
  light: boolean;
}

/**
 * 栈式记录当前页面上所有请求的状态栏样式：
 * 后挂载的页面/浮层（如照片预览）优先；浮层卸载后自动恢复下层页面最近一次的样式。
 */
const stack: StatusBarEntry[] = [];

function syncStatusBarStyle(): void {
  const top = stack[stack.length - 1];
  void setStatusBarStyle(top ? top.light : false);
}

/**
 * 根据页面顶部背景给系统状态栏图标设置深/浅色。
 * 用法：useStatusBarStyle(true) 深色头部白字；useStatusBarStyle(false) 浅色头部深字。
 * 仅在真机(App)生效，H5 预览时自动跳过。
 */
export function useStatusBarStyle(light: boolean): void {
  const idRef = useRef<symbol>(Symbol('statusBarStyle'));

  useEffect(() => {
    const id = idRef.current;
    const existingIndex = stack.findIndex((entry) => entry.id === id);
    if (existingIndex >= 0) {
      stack.splice(existingIndex, 1);
    }
    stack.push({ id, light });
    syncStatusBarStyle();
  }, [light]);

  // 离开页面/关闭浮层时移除自身记录，让栈顶恢复为下层页面的样式（无下层时恢复深色图标）
  useEffect(() => {
    const id = idRef.current;
    return () => {
      const index = stack.findIndex((entry) => entry.id === id);
      if (index >= 0) {
        stack.splice(index, 1);
        syncStatusBarStyle();
      }
    };
  }, []);
}

/**
 * 滚动感知的状态栏样式（适用于深色头部随页面一起滚走的场景）：
 * 目标顶部区域还在状态栏下方时用白色图标，向上滚出状态栏后切回深色图标；
 * 进出阈值留 8px 滞回，避免边界处来回抖动。
 *
 * @param scrollerRef 滚动容器
 * @param targetRef 顶部深色区域（头部/背景图/Hero）
 * @param resetKey 目标高度变化时（如展开头部）传入，用于重新计算阈值
 */
export function useTopAreaStatusBar(
  scrollerRef: { current: HTMLElement | null },
  targetRef: { current: HTMLElement | null },
  resetKey?: unknown,
): void {
  const [underStatusBar, setUnderStatusBar] = useState(true);
  useStatusBarStyle(underStatusBar);

  useEffect(() => {
    const scroller = scrollerRef.current;
    const target = targetRef.current;
    if (!scroller || !target) return;
    let current: boolean | null = null;
    const update = () => {
      const safeTop =
        parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--safe-top')) || 0;
      const threshold = Math.max(target.offsetHeight - safeTop, 0);
      const scrollTop = scroller.scrollTop;
      let next: boolean;
      if (current === null) {
        next = scrollTop < threshold;
      } else if (current) {
        next = scrollTop < threshold + 8;
      } else {
        next = scrollTop < threshold - 8;
      }
      current = next;
      setUnderStatusBar(next);
    };
    update();
    scroller.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      scroller.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);
}
