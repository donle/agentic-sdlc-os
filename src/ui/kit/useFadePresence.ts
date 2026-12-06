/**
 * @file useFadePresence.ts
 * @description 浮层先挂上、再淡入；关掉时先淡出，动画结束后再卸掉。
 */

import { useEffect, useState } from 'react';

export function useFadePresence(open: boolean, ms = 280): { present: boolean; visible: boolean } {
  const [present, setPresent] = useState(open);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (open) {
      setPresent(true);
      let inner = 0;
      const outer = requestAnimationFrame(() => {
        inner = requestAnimationFrame(() => setVisible(true));
      });
      return () => {
        cancelAnimationFrame(outer);
        cancelAnimationFrame(inner);
      };
    }
    setVisible(false);
    const timer = window.setTimeout(() => setPresent(false), ms);
    return () => window.clearTimeout(timer);
  }, [open, ms]);

  return { present, visible };
}
