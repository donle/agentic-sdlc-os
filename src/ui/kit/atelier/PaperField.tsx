/**
 * @file PaperField.tsx
 * @description 字段外壳：标题、控件、说明或错误。控件自己传进来。
 */

import type { ReactNode } from 'react';

export function PaperField({
  label,
  hint,
  error,
  children,
}: {
  label: string;
  hint?: string;
  error?: string;
  children: ReactNode;
}) {
  return (
    <div className="atelier atelier-field">
      <span className="atelier-kicker">{label}</span>
      {children}
      {error !== undefined ? (
        <span className="atelier-field__error" role="alert">
          {error}
        </span>
      ) : hint !== undefined ? (
        <span className="atelier-field__hint">{hint}</span>
      ) : null}
    </div>
  );
}
