import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import mascotImage from '@/assets/ai-girl-mascot.png';
import { useAiFloatEnabled } from '@/hooks/useAiFloatEnabled';

const GREETING_SEEN_KEY = 'bwx-ai-float-greeting-seen-v4';
const POSITION_KEY = 'bwx-ai-float-position-v1';
const EDGE_MARGIN = 4;
const DRAG_THRESHOLD = 6;
const BUBBLE_TITLE = 'AI 班级助手 · 鲸宝';
const GREETING_TEXT = '嗨，我是鲸宝，你的 AI 班级助手，点我试试～';
const TIP_FIRST_DELAY_MS = 1800;
const TIP_VISIBLE_MS = 6000;
const TIP_INTERVAL_MS = 22000;

interface AiFloatAssistantProps {
  tipMessages: string[];
  showBadge?: boolean;
}

type BubbleKind = 'greeting' | 'tip';

interface FloatPosition {
  x: number;
  y: number;
}

interface StoredPosition {
  xRatio: number;
  yRatio: number;
}

interface DragState {
  pointerId: number;
  startPointerX: number;
  startPointerY: number;
  startX: number;
  startY: number;
  frameWidth: number;
  frameHeight: number;
  fabWidth: number;
  fabHeight: number;
  moved: boolean;
  lastX: number;
  lastY: number;
}

function getSafeInset(name: '--safe-top' | '--safe-bottom'): number {
  try {
    const raw = window.getComputedStyle(document.documentElement).getPropertyValue(name);
    const value = Number.parseFloat(raw);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

function getBounds(frameWidth: number, frameHeight: number, fabWidth: number, fabHeight: number) {
  const safeTop = getSafeInset('--safe-top');
  const safeBottom = getSafeInset('--safe-bottom');
  const minX = EDGE_MARGIN;
  const minY = Math.max(EDGE_MARGIN, safeTop + EDGE_MARGIN);
  const maxX = Math.max(minX, frameWidth - fabWidth - EDGE_MARGIN);
  const maxY = Math.max(minY, frameHeight - fabHeight - Math.max(EDGE_MARGIN, safeBottom + EDGE_MARGIN));
  return { minX, minY, maxX, maxY };
}

function clampPosition(
  x: number,
  y: number,
  frameWidth: number,
  frameHeight: number,
  fabWidth: number,
  fabHeight: number
): FloatPosition {
  const { minX, minY, maxX, maxY } = getBounds(frameWidth, frameHeight, fabWidth, fabHeight);
  return {
    x: Math.min(Math.max(x, minX), maxX),
    y: Math.min(Math.max(y, minY), maxY),
  };
}

function readStoredPosition(): StoredPosition | null {
  try {
    const raw = window.localStorage.getItem(POSITION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredPosition>;
    if (typeof parsed.xRatio !== 'number' || typeof parsed.yRatio !== 'number') return null;
    if (!Number.isFinite(parsed.xRatio) || !Number.isFinite(parsed.yRatio)) return null;
    return {
      xRatio: Math.min(1, Math.max(0, parsed.xRatio)),
      yRatio: Math.min(1, Math.max(0, parsed.yRatio)),
    };
  } catch {
    return null;
  }
}

function positionFromStored(
  stored: StoredPosition,
  frameWidth: number,
  frameHeight: number,
  fabWidth: number,
  fabHeight: number
): FloatPosition {
  const { minX, minY, maxX, maxY } = getBounds(frameWidth, frameHeight, fabWidth, fabHeight);
  return {
    x: minX + stored.xRatio * (maxX - minX),
    y: minY + stored.yRatio * (maxY - minY),
  };
}

function saveStoredPosition(
  position: FloatPosition,
  frameWidth: number,
  frameHeight: number,
  fabWidth: number,
  fabHeight: number
) {
  try {
    const { minX, minY, maxX, maxY } = getBounds(frameWidth, frameHeight, fabWidth, fabHeight);
    const rangeX = maxX - minX;
    const rangeY = maxY - minY;
    const payload: StoredPosition = {
      xRatio: rangeX > 0 ? Math.min(1, Math.max(0, (position.x - minX) / rangeX)) : 0,
      yRatio: rangeY > 0 ? Math.min(1, Math.max(0, (position.y - minY) / rangeY)) : 0,
    };
    window.localStorage.setItem(POSITION_KEY, JSON.stringify(payload));
  } catch {
    // 本地存储不可用时位置只在当前页面生效
  }
}

export default function AiFloatAssistant({ tipMessages, showBadge = false }: AiFloatAssistantProps) {
  const navigate = useNavigate();
  const [enabled] = useAiFloatEnabled();
  const [bubbleKind, setBubbleKind] = useState<BubbleKind>(() => {
    try {
      return window.localStorage.getItem(GREETING_SEEN_KEY) ? 'tip' : 'greeting';
    } catch {
      return 'greeting';
    }
  });
  const [bubbleVisible, setBubbleVisible] = useState(() => {
    try {
      return !window.localStorage.getItem(GREETING_SEEN_KEY);
    } catch {
      return true;
    }
  });
  const [tipIndex, setTipIndex] = useState(0);
  const [tipsSuppressed, setTipsSuppressed] = useState(false);
  const hasShownTipRef = useRef(false);
  const [position, setPosition] = useState<FloatPosition | null>(null);
  const [dragging, setDragging] = useState(false);
  const frameRef = useRef<HTMLDivElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickRef = useRef(false);

  const markGreetingSeen = useCallback(() => {
    try {
      window.localStorage.setItem(GREETING_SEEN_KEY, '1');
    } catch {
      // 本地存储不可用时仅关闭当前气泡
    }
  }, []);

  // 恢复上次拖动位置；屏幕尺寸变化时按比例重新映射并始终限制在屏幕内
  useLayoutEffect(() => {
    if (!enabled) return;
    const frame = frameRef.current;
    const fab = fabRef.current;
    if (!frame || !fab) return;

    const updatePosition = () => {
      const currentFrame = frameRef.current;
      const currentFab = fabRef.current;
      if (!currentFrame || !currentFab) return;
      const frameRect = currentFrame.getBoundingClientRect();
      const fabRect = currentFab.getBoundingClientRect();
      const stored = readStoredPosition();
      if (stored) {
        setPosition(positionFromStored(stored, frameRect.width, frameRect.height, fabRect.width, fabRect.height));
        return;
      }
      setPosition((prev) => {
        const baseX = prev ? prev.x : fabRect.left - frameRect.left;
        const baseY = prev ? prev.y : fabRect.top - frameRect.top;
        return clampPosition(baseX, baseY, frameRect.width, frameRect.height, fabRect.width, fabRect.height);
      });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('orientationchange', updatePosition);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('orientationchange', updatePosition);
    };
  }, [enabled]);

  // 首屏问候收起后 / 之后再次进入首页：定时弹出动态提醒，展示几秒后自动收起
  useEffect(() => {
    if (!enabled || bubbleVisible || tipsSuppressed || tipMessages.length === 0) return;
    const delay = hasShownTipRef.current ? TIP_INTERVAL_MS : TIP_FIRST_DELAY_MS;
    const timer = window.setTimeout(() => {
      hasShownTipRef.current = true;
      setBubbleKind('tip');
      setBubbleVisible(true);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [enabled, bubbleVisible, tipsSuppressed, tipMessages.length, tipIndex]);

  useEffect(() => {
    if (!enabled || !bubbleVisible || bubbleKind !== 'tip') return;
    const timer = window.setTimeout(() => {
      setBubbleVisible(false);
      setTipIndex((index) => index + 1);
    }, TIP_VISIBLE_MS);
    return () => window.clearTimeout(timer);
  }, [enabled, bubbleVisible, bubbleKind]);

  const handleOpenAssistant = () => {
    markGreetingSeen();
    setBubbleVisible(false);
    navigate('/ai-assistant');
  };

  const handleDismissBubble = () => {
    markGreetingSeen();
    setBubbleVisible(false);
    if (bubbleKind === 'tip') setTipsSuppressed(true);
  };

  const handleFabPointerDown = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const frame = frameRef.current;
    const fab = fabRef.current;
    if (!frame || !fab) return;
    const frameRect = frame.getBoundingClientRect();
    const fabRect = fab.getBoundingClientRect();
    dragRef.current = {
      pointerId: e.pointerId,
      startPointerX: e.clientX,
      startPointerY: e.clientY,
      startX: fabRect.left - frameRect.left,
      startY: fabRect.top - frameRect.top,
      frameWidth: frameRect.width,
      frameHeight: frameRect.height,
      fabWidth: fabRect.width,
      fabHeight: fabRect.height,
      moved: false,
      lastX: fabRect.left - frameRect.left,
      lastY: fabRect.top - frameRect.top,
    };
    suppressClickRef.current = false;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // 部分 WebView 不支持指针捕获，忽略即可
    }
    setDragging(true);
  };

  const handleFabPointerMove = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const dx = e.clientX - drag.startPointerX;
    const dy = e.clientY - drag.startPointerY;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
    if (!drag.moved) {
      drag.moved = true;
      markGreetingSeen();
      setBubbleVisible(false);
      setTipsSuppressed(true);
    }
    const next = clampPosition(
      drag.startX + dx,
      drag.startY + dy,
      drag.frameWidth,
      drag.frameHeight,
      drag.fabWidth,
      drag.fabHeight
    );
    drag.lastX = next.x;
    drag.lastY = next.y;
    setPosition(next);
  };

  const handleFabPointerEnd = (e: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setDragging(false);
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // 忽略释放失败
    }
    if (drag.moved) {
      suppressClickRef.current = true;
      saveStoredPosition(
        { x: drag.lastX, y: drag.lastY },
        drag.frameWidth,
        drag.frameHeight,
        drag.fabWidth,
        drag.fabHeight
      );
    }
  };

  const handleFabClick = () => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    handleOpenAssistant();
  };

  if (!enabled) return null;

  const anchorStyle = position
    ? { left: `${position.x}px`, top: `${position.y}px`, right: 'auto', bottom: 'auto' }
    : undefined;
  const activeTip = tipMessages.length > 0 ? tipMessages[tipIndex % tipMessages.length] : null;
  const bubbleContent = bubbleKind === 'greeting' ? GREETING_TEXT : activeTip;

  return createPortal(
    <div className="bwx-ai-float-overlay">
      <div ref={frameRef} className="bwx-ai-float-frame">
        <div
          className={`bwx-ai-float-anchor${dragging ? ' is-dragging' : ''}`}
          style={anchorStyle}
        >
          {bubbleVisible && bubbleContent && (
            <div className="bwx-ai-float-bubble bwx-ai-float-bubble-in">
              <button
                type="button"
                className="bwx-ai-float-close"
                aria-label="关闭提示"
                onClick={handleDismissBubble}
              >
                ×
              </button>
              <button type="button" className="bwx-ai-float-bubble-text" onClick={handleOpenAssistant}>
                <strong>{BUBBLE_TITLE}</strong>
                <span>{bubbleContent}</span>
              </button>
            </div>
          )}
          <div className="bwx-ai-float-bob">
            <button
              ref={fabRef}
              type="button"
              className="bwx-ai-float-fab"
              aria-label="打开 AI 班级助手（可拖动）"
              onPointerDown={handleFabPointerDown}
              onPointerMove={handleFabPointerMove}
              onPointerUp={handleFabPointerEnd}
              onPointerCancel={handleFabPointerEnd}
              onClick={handleFabClick}
            >
              <span className="bwx-ai-float-mascot">
                <img src={mascotImage} alt="" draggable={false} />
              </span>
              <span className="bwx-ai-float-tag" aria-hidden="true">
                AI
              </span>
              {showBadge && <span className="bwx-ai-float-badge" aria-hidden="true" />}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}
