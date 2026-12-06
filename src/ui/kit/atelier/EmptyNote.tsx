/**
 * @file EmptyNote.tsx
 * @description 空着的时候放一张说明，可以带一个动作。
 */

import type { ReactNode } from 'react';

export function EmptyNote({
  title,
  detail,
  action,
}: {
  title: string;
  detail?: string;
  action?: ReactNode;
}) {
  return (
    <div className="atelier atelier-empty">
      <strong>{title}</strong>
      {detail !== undefined ? <p>{detail}</p> : null}
      {action}
    </div>
  );
}
