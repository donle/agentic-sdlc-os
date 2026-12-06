/**
 * @file FactList.tsx
 * @description 事实清单。左边是名字，右边是值。
 */

import type { ReactNode } from 'react';

export function FactList({ items }: { items: ReadonlyArray<{ label: string; value: ReactNode }> }) {
  return (
    <dl className="atelier atelier-facts">
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
