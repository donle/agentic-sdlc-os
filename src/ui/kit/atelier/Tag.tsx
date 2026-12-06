/**
 * @file Tag.tsx
 * @description 标签。可以带一颗去掉的钮。
 */

import type { ReactNode } from 'react';

export function Tag({ children, onRemove }: { children: ReactNode; onRemove?: () => void }) {
  return (
    <span className="atelier atelier-tag">
      <span>{children}</span>
      {onRemove !== undefined ? (
        <button type="button" aria-label="去掉" onClick={onRemove}>
          ×
        </button>
      ) : null}
    </span>
  );
}
