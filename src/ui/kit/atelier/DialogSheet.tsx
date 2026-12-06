/**
 * @file DialogSheet.tsx
 * @description 居中的对话纸。遮罩和关闭都是自绘按钮。
 */

import { useEffect, type ReactNode } from 'react';

export function DialogSheet({
  open,
  title,
  children,
  footer,
  onClose,
}: {
  open: boolean;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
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

  if (!open) {
    return null;
  }

  return (
    <div className="atelier-layer">
      <button type="button" className="atelier-layer__shade" aria-label="关闭" onClick={onClose} />
      <div className="atelier atelier-dialog" role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <h3>{title}</h3>
          <button type="button" aria-label="关闭" onClick={onClose}>
            ×
          </button>
        </header>
        <div className="atelier-dialog__body">{children}</div>
        {footer !== undefined ? <footer>{footer}</footer> : null}
      </div>
    </div>
  );
}
