/**
 * @file Hint.tsx
 * @description 悬停或聚焦时冒出的纸片说明。不是系统 tooltip。
 */

import type { ReactNode } from 'react';

export function Hint({ text, children }: { text: string; children: ReactNode }) {
  return (
    <span className="atelier atelier-hint">
      {children}
      <span role="tooltip" className="atelier-hint__bubble">
        {text}
      </span>
    </span>
  );
}
