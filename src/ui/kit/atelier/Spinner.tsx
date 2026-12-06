/**
 * @file Spinner.tsx
 * @description 转着的木环，表示还在忙。
 */

export function Spinner({ label = '正在准备' }: { label?: string }) {
  return (
    <span className="atelier atelier-spinner" role="status">
      <i aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
