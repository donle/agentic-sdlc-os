/**
 * @file Pager.tsx
 * @description 分页。页码是按钮，不用下拉选页。
 */

export function Pager({
  page,
  pageCount,
  onChange,
}: {
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
}) {
  const safeCount = Math.max(1, pageCount);
  const current = Math.min(Math.max(1, page), safeCount);
  const visible = Array.from({ length: safeCount }, (_, index) => index + 1).filter(
    (n) => n === 1 || n === safeCount || Math.abs(n - current) <= 1,
  );
  const cells: Array<number | 'gap'> = [];
  visible.forEach((n, index) => {
    const prev = visible[index - 1];
    if (prev !== undefined && n - prev > 1) {
      cells.push('gap');
    }
    cells.push(n);
  });

  return (
    <nav className="atelier atelier-pager" aria-label="分页">
      <button type="button" disabled={current <= 1} onClick={() => onChange(current - 1)}>
        上一页
      </button>
      {cells.map((cell, index) =>
        cell === 'gap' ? (
          <span key={`gap-${index}`}>…</span>
        ) : (
          <button
            key={cell}
            type="button"
            aria-current={cell === current ? 'page' : undefined}
            onClick={() => onChange(cell)}
          >
            {cell}
          </button>
        ),
      )}
      <button type="button" disabled={current >= safeCount} onClick={() => onChange(current + 1)}>
        下一页
      </button>
    </nav>
  );
}
