/**
 * @file QuietLink.tsx
 * @description 看起来像链接的按钮。不跳走页面，只触发动作。
 */

import type { ReactNode } from 'react';

export function QuietLink({ children, onClick }: { children: ReactNode; onClick?: () => void }) {
  return (
    <button type="button" className="atelier atelier-quiet-link" onClick={onClick}>
      {children}
    </button>
  );
}
