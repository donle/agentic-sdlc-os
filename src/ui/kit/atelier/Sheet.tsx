/**
 * @file Sheet.tsx
 * @description 一张纸卡片：标题、操作、正文、页脚。
 */

import type { ReactNode } from 'react';

export function Sheet({
  title,
  subtitle,
  actions,
  footer,
  children,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="atelier atelier-sheet">
      {title !== undefined || actions !== undefined ? (
        <header className="atelier-sheet__head">
          <div>
            {title !== undefined ? <h3>{title}</h3> : null}
            {subtitle !== undefined ? <p>{subtitle}</p> : null}
          </div>
          {actions}
        </header>
      ) : null}
      <div className="atelier-sheet__body">{children}</div>
      {footer !== undefined ? <footer className="atelier-sheet__foot">{footer}</footer> : null}
    </section>
  );
}
