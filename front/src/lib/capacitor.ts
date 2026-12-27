import { Capacitor } from '@capacitor/core';
import { StatusBar as CapStatusBar, Style } from '@capacitor/status-bar';

/** 是否运行在原生 App（真机/模拟器）中；浏览器/微信小程序里为 false */
export const isNative = Capacitor.isNativePlatform();

interface AndroidBridgeLike {
  getSafeAreaTop?: () => number;
  getSafeAreaBottom?: () => number;
  getStatusBarHeight?: () => number;
  getNavigationBarHeight?: () => number;
}

/**
 * 读取原生安全区并写入 CSS 变量。
 * 优先使用 getSafeAreaTop / getSafeAreaBottom：原生会返回「WebView 实际被系统栏占用的高度」，
 * 如果某机型没能让 WebView 铺到状态栏后面（WebView 自身已下移），重叠高度为 0，页面不会再叠一次间距。
 * 启动瞬间 WindowInsets 可能尚未就绪，需要延迟补测；原生 insets 变化时也会通过 __bwxRefreshSafeArea 主动刷新。
 */
function applySafeArea(): void {
  if (!isNative) return;
  const bridge = (window as unknown as { AndroidBridge?: AndroidBridgeLike }).AndroidBridge;
  if (!bridge) return;
  const dpr = window.devicePixelRatio || 1;
  // 桥返回物理像素，需除以 devicePixelRatio 换算成 CSS 像素
  const topRaw =
    typeof bridge.getSafeAreaTop === 'function'
      ? bridge.getSafeAreaTop()
      : typeof bridge.getStatusBarHeight === 'function'
        ? bridge.getStatusBarHeight()
        : 0;
  const bottomRaw =
    typeof bridge.getSafeAreaBottom === 'function'
      ? bridge.getSafeAreaBottom()
      : typeof bridge.getNavigationBarHeight === 'function'
        ? bridge.getNavigationBarHeight()
        : 0;
  document.documentElement.style.setProperty('--safe-top', `${Math.max(0, topRaw) / dpr}px`);
  document.documentElement.style.setProperty('--safe-bottom', `${Math.max(0, bottomRaw) / dpr}px`);
}

/**
 * App 启动时初始化状态栏（仅真机/模拟器生效，H5 预览不受影响）。
 * - 窗口沉浸式（WebView 铺到状态栏后面）统一由原生 MainActivity 控制，这里不再调用
 *   setOverlaysWebView / setBackgroundColor：它们在 Android 15 上已失效，且旧 flags 会与原生 EdgeToEdge 互相覆盖，
 *   导致部分机型 WebView 掉回状态栏下方、顶部出现色带
 * - 默认深色图标（多数页面为浅色头部）；页面可按背景用 useStatusBarStyle 覆盖
 * - 顶部/底部安全区通过原生桥写入 --safe-top / --safe-bottom
 */
export async function initStatusBar(): Promise<void> {
  if (!isNative) return;
  try {
    // 标记原生环境：用于 CSS 隐藏各页面内联的模拟状态栏(9:41/100%)
    document.documentElement.classList.add('is-native');
    // 供原生在 insets 变化时主动回调刷新
    (window as unknown as { __bwxRefreshSafeArea?: () => void }).__bwxRefreshSafeArea = applySafeArea;
    applySafeArea();
    // 启动瞬间 insets 可能为 0，布局完成后再补测一次
    window.setTimeout(applySafeArea, 300);
    window.addEventListener('resize', applySafeArea);
    window.visualViewport?.addEventListener('resize', applySafeArea);
    await CapStatusBar.setStyle({ style: Style.Light });
  } catch (e) {
    console.warn('[statusbar] init failed', e);
  }
}

/**
 * 根据页面顶部背景切换系统状态栏图标颜色：
 * - light = true  ：深色/渐变头部 → 浅色(白)时间电量图标
 * - light = false ：浅色/白色头部 → 深色(黑)时间电量图标
 */
export async function setStatusBarStyle(light: boolean): Promise<void> {
  if (!isNative) return;
  try {
    // 注意 Capacitor 的 Style 语义：Style.Dark = 深色背景用浅色(白)图标，
    // Style.Light = 浅色背景用深色(黑)图标，与参数 light(浅色图标) 需要反向映射
    await CapStatusBar.setStyle({ style: light ? Style.Dark : Style.Light });
  } catch (e) {
    console.warn('[statusbar] setStyle failed', e);
  }
}
