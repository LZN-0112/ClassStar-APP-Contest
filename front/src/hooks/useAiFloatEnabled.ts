import { useCallback, useEffect, useState } from 'react';

const STORAGE_KEY = 'bwx-ai-float-enabled';
const CHANGE_EVENT = 'bwx-ai-float-enabled-change';

function readAiFloatEnabled(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function useAiFloatEnabled() {
  const [enabled, setEnabledState] = useState(readAiFloatEnabled);

  useEffect(() => {
    const sync = () => setEnabledState(readAiFloatEnabled());
    window.addEventListener(CHANGE_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(CHANGE_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const setEnabled = useCallback((next: boolean) => {
    try {
      window.localStorage.setItem(STORAGE_KEY, next ? '1' : '0');
    } catch {
      // 本地存储不可用时仅当前会话生效
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
    setEnabledState(next);
  }, []);

  return [enabled, setEnabled] as const;
}
