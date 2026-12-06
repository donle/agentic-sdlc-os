/**
 * @file PaperSecret.tsx
 * @description 口令纸面。只画圆点，不放密码输入框。
 */

import { type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react';
import { PaperShell } from './shared.tsx';

export function PaperSecret({
  value,
  onChange,
  placeholder,
  label,
  disabled = false,
  ariaLabel,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: ReactNode;
  disabled?: boolean;
  ariaLabel?: string;
  className?: string;
}) {
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) {
      return;
    }
    if (event.key === 'Backspace') {
      event.preventDefault();
      onChange(value.slice(0, -1));
      return;
    }
    if (event.key === 'Enter' || event.metaKey || event.ctrlKey || event.altKey) {
      return;
    }
    if (event.key.length === 1) {
      event.preventDefault();
      onChange(value + event.key);
    }
  };

  const onPaste = (event: ClipboardEvent<HTMLDivElement>) => {
    if (disabled) {
      return;
    }
    event.preventDefault();
    onChange(value + event.clipboardData.getData('text').replace(/\s/g, ''));
  };

  return (
    <PaperShell label={label} disabled={disabled} block className={className}>
      <div
        className="atelier-secret"
        role="textbox"
        tabIndex={disabled ? -1 : 0}
        aria-label={ariaLabel ?? (typeof label === 'string' ? label : '口令')}
        aria-disabled={disabled || undefined}
        onKeyDown={onKeyDown}
        onPaste={onPaste}
      >
        {value.length > 0 ? (
          <span aria-hidden="true">{'●'.repeat(Math.min(value.length, 24))}</span>
        ) : (
          <span className="atelier-placeholder is-static">{placeholder}</span>
        )}
      </div>
    </PaperShell>
  );
}
