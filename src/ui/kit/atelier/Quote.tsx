/**
 * @file Quote.tsx
 * @description 引用一段话，下面可以署名。
 */

import type { ReactNode } from 'react';

export function Quote({ children, by }: { children: ReactNode; by?: string }) {
  return (
    <blockquote className="atelier atelier-quote">
      <p>{children}</p>
      {by !== undefined ? <footer>{by}</footer> : null}
    </blockquote>
  );
}
