/**
 * @file Cluster.tsx
 * @description 一堆小零件自动换行贴在一起。
 */

import type { ReactNode } from 'react';

export function Cluster({ children, gap = 6 }: { children: ReactNode; gap?: number }) {
  return (
    <div className="atelier atelier-cluster" style={{ gap }}>
      {children}
    </div>
  );
}
