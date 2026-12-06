/**
 * @file VStack.tsx
 * @description 纵向排列。
 */

import type { ReactNode } from 'react';

export function VStack({ children, gap = 8 }: { children: ReactNode; gap?: number }) {
  return (
    <div className="atelier atelier-vstack" style={{ gap }}>
      {children}
    </div>
  );
}
