/**
 * @file Toolbar.tsx
 * @description 工具条。左边一组，右边一组。
 */

import type { ReactNode } from 'react';

export function Toolbar({ start, end }: { start?: ReactNode; end?: ReactNode }) {
  return (
    <div className="atelier atelier-toolbar">
      <div>{start}</div>
      <div>{end}</div>
    </div>
  );
}
