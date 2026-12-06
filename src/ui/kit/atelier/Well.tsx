/**
 * @file Well.tsx
 * @description 凹进去的一小块纸面，用来托住一组控件。
 */

import type { ReactNode } from 'react';

export function Well({ children }: { children: ReactNode }) {
  return <div className="atelier atelier-well">{children}</div>;
}
