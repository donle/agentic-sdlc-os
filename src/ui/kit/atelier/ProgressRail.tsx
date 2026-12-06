/**
 * @file ProgressRail.tsx
 * @description 一条进度。当前走到多少，用木条填上。
 */

export function ProgressRail({
  value,
  max = 100,
  label,
}: {
  value: number;
  max?: number;
  label: string;
}) {
  const ratio = max <= 0 ? 0 : Math.min(1, Math.max(0, value / max));
  return (
    <div
      className="atelier atelier-progress"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={value}
    >
      <span style={{ width: `${ratio * 100}%` }} />
    </div>
  );
}
