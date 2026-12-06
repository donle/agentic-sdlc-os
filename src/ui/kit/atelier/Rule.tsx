/**
 * @file Rule.tsx
 * @description 一条分隔线，中间可以写小字。
 */

export function Rule({ label }: { label?: string }) {
  return (
    <div className="atelier atelier-rule" role="separator">
      <i />
      {label !== undefined ? <span>{label}</span> : null}
      <i />
    </div>
  );
}
