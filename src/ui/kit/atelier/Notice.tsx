/**
 * @file Notice.tsx
 * @description 贴在页面里的一条提醒。
 */

import type { ReactNode } from 'react';

export function Notice({
  title,
  children,
  tone = 'wood',
}: {
  title: string;
  children?: ReactNode;
  tone?: 'wood' | 'sage' | 'rose';
}) {
  return (
    <div className={`atelier atelier-notice is-${tone}`} role="status">
      <strong>{title}</strong>
      {children !== undefined ? <p>{children}</p> : null}
    </div>
  );
}
