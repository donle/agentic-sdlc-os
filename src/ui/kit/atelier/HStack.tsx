/**
 * @file HStack.tsx
 * @description 横向排列，窄的时候可以换行。
 */

import type { ReactNode } from 'react';

export function HStack({
  children,
  gap = 8,
  align = 'center',
}: {
  children: ReactNode;
  gap?: number;
  align?: 'start' | 'center' | 'end';
}) {
  return (
    <div className={`atelier atelier-hstack is-${align}`} style={{ gap }}>
      {children}
    </div>
  );
}
