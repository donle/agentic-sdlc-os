/**
 * @file TabStrip.tsx
 * @description 一排标签。点哪个，哪个亮。不是下拉。
 */

export interface TabPiece {
  readonly id: string;
  readonly label: string;
  readonly count?: number;
}

export function TabStrip({
  tabs,
  activeId,
  onChange,
  ariaLabel,
}: {
  tabs: ReadonlyArray<TabPiece>;
  activeId: string;
  onChange: (id: string) => void;
  ariaLabel: string;
}) {
  return (
    <div className="atelier atelier-tabstrip" role="tablist" aria-label={ariaLabel}>
      {tabs.map((tab) => {
        const on = tab.id === activeId;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={on}
            className={on ? 'is-on' : ''}
            onClick={() => onChange(tab.id)}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined ? <i>{tab.count}</i> : null}
          </button>
        );
      })}
    </div>
  );
}
