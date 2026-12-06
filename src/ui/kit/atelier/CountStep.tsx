/**
 * @file CountStep.tsx
 * @description 加减步进。两个按钮夹着数字，不是 number input。
 */

export function CountStep({
  value,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  ariaLabel,
  disabled = false,
}: {
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (value: number) => void;
  ariaLabel: string;
  disabled?: boolean;
}) {
  return (
    <div className="atelier-count" role="group" aria-label={ariaLabel}>
      <button
        type="button"
        disabled={disabled || value <= min}
        aria-label="减少"
        onClick={() => onChange(Math.max(min, value - step))}
      >
        −
      </button>
      <strong>{value}</strong>
      <button
        type="button"
        disabled={disabled || value >= max}
        aria-label="增加"
        onClick={() => onChange(Math.min(max, value + step))}
      >
        +
      </button>
    </div>
  );
}
