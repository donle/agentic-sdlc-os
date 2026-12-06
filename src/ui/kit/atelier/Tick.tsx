/**
 * @file Tick.tsx
 * @description 勾选。自绘方框按钮，不是 checkbox input。
 */

import type { ReactNode } from 'react';

export function Tick({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      className="atelier-tick"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="atelier-tick__box" aria-hidden="true">
        {checked ? <i /> : null}
      </span>
      {children !== undefined ? <span className="atelier-tick__label">{children}</span> : null}
    </button>
  );
}
