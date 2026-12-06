/**
 * @file StatTile.tsx
 * @description 一块数字。上面是名字，中间是大数字，下面可以写一句。
 */

export function StatTile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="atelier atelier-stat">
      <span>{label}</span>
      <strong>{value}</strong>
      {hint !== undefined ? <p>{hint}</p> : null}
    </div>
  );
}
