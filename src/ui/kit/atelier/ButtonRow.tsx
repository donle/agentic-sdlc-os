/**
 * @file ButtonRow.tsx
 * @description 把几个按钮排成一组，间距固定。
 */

import type { ReactNode } from 'react';

export function ButtonRow({ children }: { children: ReactNode }) {
  return <div className="atelier atelier-button-row">{children}</div>;
}
