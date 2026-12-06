/**
 * @file Stamp.tsx
 * @description 状态印。一小块带颜色的纸。
 */

import type { ReactNode } from 'react';

export function Stamp({
  children,
  tone = 'wood',
}: {
  children: ReactNode;
  tone?: 'wood' | 'sage' | 'rose' | 'ink';
}) {
  return <span className={`atelier atelier-stamp is-${tone}`}>{children}</span>;
}
