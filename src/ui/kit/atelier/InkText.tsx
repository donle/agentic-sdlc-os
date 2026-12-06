/**
 * @file InkText.tsx
 * @description 暖光字阶。标题、正文、附注、标签各一档。
 */

import type { ReactNode } from 'react';

export function InkText({
  variant = 'body',
  children,
}: {
  variant?: 'display' | 'title' | 'body' | 'note' | 'label';
  children: ReactNode;
}) {
  return <div className={`atelier atelier-text is-${variant}`}>{children}</div>;
}
