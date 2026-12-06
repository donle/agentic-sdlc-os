/**
 * @file StepRail.tsx
 * @description 步骤轨。已经走过的、正在走的、还没到的分开画。
 */

export function StepRail({
  steps,
  current,
  onSelect,
}: {
  steps: ReadonlyArray<{ id: string; label: string }>;
  current: number;
  onSelect?: (index: number) => void;
}) {
  return (
    <ol className="atelier atelier-steps">
      {steps.map((step, index) => {
        const state = index < current ? 'done' : index === current ? 'now' : 'wait';
        const inner = (
          <>
            <i>{index + 1}</i>
            <span>{step.label}</span>
          </>
        );
        return (
          <li key={step.id} className={`is-${state}`}>
            {onSelect !== undefined ? (
              <button
                type="button"
                onClick={() => onSelect(index)}
                aria-current={state === 'now' ? 'step' : undefined}
              >
                {inner}
              </button>
            ) : (
              inner
            )}
          </li>
        );
      })}
    </ol>
  );
}
