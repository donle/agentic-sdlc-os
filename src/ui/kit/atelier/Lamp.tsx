/**
 * @file Lamp.tsx
 * @description 台灯开关。自绘轨道，不是 checkbox input。
 */

import type { ReactNode } from 'react';

export function Lamp({
  checked,
  onChange,
  disabled = false,
  ariaLabel,
  children,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      role="switch"
      className={`atelier-lamp ${checked ? 'is-on' : ''}`}
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
    >
      <span className="atelier-lamp__track" aria-hidden="true">
        <i />
      </span>
      {children !== undefined ? <span>{children}</span> : null}
    </button>
  );
}
