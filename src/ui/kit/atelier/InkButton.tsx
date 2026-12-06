/**
 * @file InkButton.tsx
 * @description 墨水按钮。木色、叶绿、玫红、安静四种。
 */

import type { ReactNode } from 'react';
import { cx } from './shared.tsx';

export function InkButton({
  children,
  tone = 'wood',
  type = 'button',
  disabled = false,
  block = false,
  size = 'md',
  onClick,
  ariaLabel,
}: {
  children: ReactNode;
  tone?: 'wood' | 'sage' | 'rose' | 'quiet';
  type?: 'button' | 'submit';
  disabled?: boolean;
  block?: boolean;
  size?: 'sm' | 'md';
  onClick?: () => void;
  ariaLabel?: string;
}) {
  return (
    <button
      type={type}
      className={cx(
        'atelier-ink',
        `atelier-ink--${tone}`,
        block && 'is-block',
        size === 'sm' && 'is-sm',
      )}
      disabled={disabled}
      onClick={onClick}
      aria-label={ariaLabel}
    >
      {children}
    </button>
  );
}
