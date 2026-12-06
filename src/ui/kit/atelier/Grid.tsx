/**
 * @file Grid.tsx
 * @description 等宽格子。
 */

import type { ReactNode } from 'react';

export function Grid({
  children,
  columns = 2,
  gap = 12,
}: {
  children: ReactNode;
  columns?: number;
  gap?: number;
}) {
  return (
    <div
      className="atelier atelier-grid"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap }}
    >
      {children}
    </div>
  );
}
