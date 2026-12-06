/**
 * @file SideSheet.tsx
 * @description 从右侧滑出的纸。用来放详情，不是下拉菜单。
 */

import { useEffect, type ReactNode } from 'react';
import { useFadePresence } from '../useFadePresence.ts';

export function SideSheet({
  open,
  title,
  children,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const { present, visible } = useFadePresence(open);

  if (!present) {
    return null;
  }

  return (
    <div className={`atelier-layer is-fade ${visible ? 'is-shown' : ''}`}>
      <button type="button" className="atelier-layer__shade" aria-label="关闭" onClick={onClose} />
      <aside className="atelier atelier-side" role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <h3>{title}</h3>
          <button type="button" aria-label="关闭" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="atelier-side__body">{children}</div>
      </aside>
    </div>
  );
}
