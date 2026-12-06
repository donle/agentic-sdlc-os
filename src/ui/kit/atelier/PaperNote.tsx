/**
 * @file PaperNote.tsx
 * @description 多行纸面。可编辑的 div，不是 textarea。
 */

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';
import { bindFace, PaperShell } from './shared.tsx';

export function PaperNote({
  value,
  onChange,
  placeholder,
  label,
  rows = 3,
  disabled = false,
  invalid = false,
  ariaLabel,
  className,
  onKeyDown,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  label?: ReactNode;
  rows?: number;
  disabled?: boolean;
  invalid?: boolean;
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
          <span className="atelier-placeholder is-top">{placeholder}</span>
        ) : null}
        <div
          ref={(node) => {
            faceRef.current = node;
            bindFace(node, value);
          }}
          className="atelier-face is-multi"
          style={{ minHeight: `${rows * 1.45}em` }}
          role="textbox"
          aria-multiline="true"
          aria-label={ariaLabel}
          aria-invalid={invalid || undefined}
          aria-disabled={disabled || undefined}
          contentEditable={disabled ? false : true}
          suppressContentEditableWarning
          onInput={(event) => onChange(event.currentTarget.textContent ?? '')}
          onKeyDown={onKeyDown}
        />
      </div>
    </PaperShell>
  );
}
