/**
 * @file ChoiceRow.tsx
 * @description 多项里选一个。选项全部摊成纸片，不用下拉菜单。
 */

import { cx, type AtelierOption } from './shared.tsx';

export function ChoiceRow({
  value,
  options,
  onChange,
  ariaLabel,
  disabled = false,
  layout = 'wrap',
  className,
}: {
  value: string;
  options: ReadonlyArray<AtelierOption>;
  onChange: (value: string) => void;
  ariaLabel: string;
  disabled?: boolean;
  layout?: 'wrap' | 'stack';
  className?: string;
}) {
  return (
    <div
      className={cx('atelier-choices', layout === 'stack' && 'is-stack', className)}
      role="radiogroup"
      aria-label={ariaLabel}
    >
      {options.map((opt) => {
        const on = opt.value === value;
        return (
          <button
            key={opt.value || opt.label}
            type="button"
            role="radio"
            aria-checked={on}
            disabled={disabled}
            className={on ? 'is-on' : ''}
            onClick={() => onChange(opt.value)}
          >
            <i aria-hidden="true" />
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
