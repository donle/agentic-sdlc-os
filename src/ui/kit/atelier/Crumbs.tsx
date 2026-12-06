/**
 * @file Crumbs.tsx
 * @description 面包屑。能点的是按钮，当前这一级只是文字。
 */

export function Crumbs({
  items,
}: {
  items: ReadonlyArray<{ label: string; onClick?: () => void }>;
}) {
  return (
    <nav className="atelier atelier-crumbs" aria-label="路径">
      {items.map((item, index) => (
        <span key={`${item.label}-${index}`}>
          {index > 0 ? <i aria-hidden="true">/</i> : null}
          {item.onClick !== undefined ? (
            <button type="button" onClick={item.onClick}>
              {item.label}
            </button>
          ) : (
            <strong>{item.label}</strong>
          )}
        </span>
      ))}
    </nav>
  );
}
