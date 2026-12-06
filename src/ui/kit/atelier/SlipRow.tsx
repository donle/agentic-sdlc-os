/**
 * @file SlipRow.tsx
 * @description 列表里的一条纸。能点就变成按钮。
 */

import type { ReactNode } from 'react';

export function SlipRow({
  title,
  meta,
  trailing,
  onClick,
}: {
  title: string;
  meta?: string;
  trailing?: ReactNode;
  onClick?: () => void;
}) {
  const body = (
    <>
      <span>
        <strong>{title}</strong>
        {meta !== undefined ? <small>{meta}</small> : null}
      </span>
      {trailing}
    </>
  );
  if (onClick !== undefined) {
    return (
      <button type="button" className="atelier atelier-slip" onClick={onClick}>
        {body}
      </button>
    );
  }
  return <div className="atelier atelier-slip">{body}</div>;
}
