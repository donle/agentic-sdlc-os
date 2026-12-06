/**
 * @file Fold.tsx
 * @description 折叠纸。一次展开一截。
 */

import type { ReactNode } from 'react';

export function Fold({
  items,
  openId,
  onToggle,
}: {
  items: ReadonlyArray<{ id: string; title: string; body: ReactNode }>;
  openId: string | null;
  onToggle: (id: string) => void;
}) {
  return (
    <div className="atelier atelier-fold">
      {items.map((item) => {
        const open = item.id === openId;
        return (
          <section key={item.id} className={open ? 'is-open' : ''}>
            <button type="button" aria-expanded={open} onClick={() => onToggle(item.id)}>
              <span>{item.title}</span>
              <i aria-hidden="true">{open ? '–' : '+'}</i>
            </button>
            {open ? <div>{item.body}</div> : null}
          </section>
        );
      })}
    </div>
  );
}
