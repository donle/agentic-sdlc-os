/**
 * @file Split.tsx
 * @description 左右两栏。窄屏改成上下。
 */

import type { ReactNode } from 'react';

export function Split({ start, end }: { start: ReactNode; end: ReactNode }) {
  return (
    <div className="atelier atelier-split">
      <div>{start}</div>
      <div>{end}</div>
    </div>
  );
}
