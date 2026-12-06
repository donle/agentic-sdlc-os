/**
 * @file TickSet.tsx
 * @description 一组勾选，可以同时选多项。不是多选下拉。
 */

import { Tick } from './Tick.tsx';
import type { AtelierOption } from './shared.tsx';

export function TickSet({
  values,
  options,
  onChange,
  ariaLabel,
  disabled = false,
}: {
  values: ReadonlyArray<string>;
  options: ReadonlyArray<AtelierOption>;
  onChange: (values: string[]) => void;
  ariaLabel: string;
  disabled?: boolean;
}) {
  const chosen = new Set(values);
  return (
    <div className="atelier atelier-tickset" role="group" aria-label={ariaLabel}>
      {options.map((opt) => (
        <Tick
          key={opt.value}
          checked={chosen.has(opt.value)}
          disabled={disabled}
          onChange={(next) => {
            const draft = new Set(chosen);
            if (next) {
              draft.add(opt.value);
            } else {
              draft.delete(opt.value);
            }
            onChange(options.map((item) => item.value).filter((id) => draft.has(id)));
          }}
        >
          {opt.label}
        </Tick>
      ))}
    </div>
  );
}
