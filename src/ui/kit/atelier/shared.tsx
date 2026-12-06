/**
 * @file shared.tsx
 * @description 暖光组件库内部共用：类名拼接、纸面外壳、可编辑纸面同步。
 * 不导出到页面。每个对外零件在同目录单独一个文件。
 */

import { type ReactNode } from 'react';

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ');
}

export interface AtelierOption {
  readonly value: string;
  readonly label: string;
}

export function bindFace(node: HTMLDivElement | null, value: string) {
  if (!node || document.activeElement === node) {
    return;
  }
  if ((node.textContent ?? '') !== value) {
    node.textContent = value;
  }
}

export function PaperShell({
  label,
  invalid,
  disabled,
  block,
  className,
  children,
}: {
  label?: ReactNode;
  invalid?: boolean;
  disabled?: boolean;
  block?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cx(
        'atelier-paper',
        invalid && 'is-invalid',
        disabled && 'is-disabled',
        block && 'is-block',
        className,
      )}
    >
      {label !== undefined ? <span className="atelier-kicker">{label}</span> : null}
      {children}
    </div>
  );
}
