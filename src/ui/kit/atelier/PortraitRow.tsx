/**
 * @file PortraitRow.tsx
 * @description 一排叠在一起的头像。
 */

import type { ReactNode } from 'react';

export function PortraitRow({ children }: { children: ReactNode }) {
  return <div className="atelier atelier-portrait-row">{children}</div>;
}
