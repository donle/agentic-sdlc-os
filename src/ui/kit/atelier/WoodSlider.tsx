/**
 * @file WoodSlider.tsx
 * @description 木纹滑杆。指针拖拽和方向键，不是 range input。
 */

import { useRef, type PointerEvent as ReactPointerEvent } from 'react';

export function WoodSlider({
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
  const trackRef = useRef<HTMLDivElement | null>(null);
  const ratio = max === min ? 0 : (value - min) / (max - min);

  const apply = (clientX: number) => {
    const track = trackRef.current;
    if (!track || disabled) {
      return;
    }
    const rect = track.getBoundingClientRect();
    const raw = min + ((clientX - rect.left) / rect.width) * (max - min);
    const snapped = Math.round(raw / step) * step;
    const next = Math.min(max, Math.max(min, snapped));
    onChange(Number(next.toFixed(4)));
  };

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    apply(event.clientX);
  };

  return (
    <div
      ref={trackRef}
      className={`atelier-slider ${disabled ? 'is-disabled' : ''}`}
      onPointerDown={onPointerDown}
      onPointerMove={(event) => {
        if (event.currentTarget.hasPointerCapture(event.pointerId)) {
          apply(event.clientX);
        }
      }}
    >
      <span className="atelier-slider__fill" style={{ width: `${ratio * 100}%` }} />
      <button
        type="button"
        className="atelier-slider__thumb"
        style={{ left: `${ratio * 100}%` }}
        role="slider"
        aria-label={ariaLabel}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={value}
        disabled={disabled}
        onKeyDown={(event) => {
          if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
            event.preventDefault();
            onChange(Math.min(max, value + step));
          }
          if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
            event.preventDefault();
            onChange(Math.max(min, value - step));
          }
        }}
      />
    </div>
  );
}
