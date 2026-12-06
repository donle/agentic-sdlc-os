/**
 * @file MeterBar.tsx
 * @description 计量条。左边名字，右边数字，中间一根木条。
 */

export function MeterBar({
  label,
  value,
  max = 100,
}: {
  label: string;
  value: number;
  max?: number;
}) {
  const ratio = max <= 0 ? 0 : Math.min(1, Math.max(0, value / max));
  return (
    <div className="atelier atelier-meter">
      <div className="atelier-meter__top">
        <span>{label}</span>
        <strong>
          {value}/{max}
        </strong>
      </div>
      <div className="atelier-meter__track">
        <i style={{ width: `${ratio * 100}%` }} />
      </div>
    </div>
  );
}
