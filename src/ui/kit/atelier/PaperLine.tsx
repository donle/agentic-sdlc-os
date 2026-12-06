/**
 * @file PaperLine.tsx
 * @description 单行纸面。可编辑的 div，不是 input。
 */

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { bindFace, PaperShell } from './shared.tsx';

export function PaperLine({
  value,
  onChange,
  placeholder,
  label,
  disabled = false,
  invalid = false,
  mono = false,
  ariaLabel,
  className,
  onKeyDown,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: ReactNode;
  disabled?: boolean;
  invalid?: boolean;
  mono?: boolean;
  ariaLabel?: string;
  className?: string;
  onKeyDown?: (event: KeyboardEvent<HTMLDivElement>) => void;
}) {
  const faceRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    bindFace(faceRef.current, value);
  }, [value]);

  return (
    <PaperShell label={label} invalid={invalid} disabled={disabled} block className={className}>
      <div className="atelier-face-wrap">
        {value === '' && placeholder ? (
          <span className="atelier-placeholder">{placeholder}</span>
        ) : null}
        <div
          ref={(node) => {
            faceRef.current = node;
            bindFace(node, value);
          }}
          className={['atelier-face', mono ? 'is-mono' : ''].filter(Boolean).join(' ')}
          role="textbox"
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          aria-disabled={disabled || undefined}
          contentEditable={disabled ? false : true}
          suppressContentEditableWarning
          onInput={(event) => {
            const next = (event.currentTarget.textContent ?? '').replace(/\n/g, '');
            if ((event.currentTarget.textContent ?? '') !== next) {
              event.currentTarget.textContent = next;
            }
            onChange(next);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
            }
            onKeyDown?.(event);
          }}
        />
      </div>
    </PaperShell>
  );
}
