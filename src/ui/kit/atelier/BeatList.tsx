/**
 * @file BeatList.tsx
 * @description 时间线。每一拍一条，圆点标在左边。
 */

export function BeatList({
  items,
}: {
  items: ReadonlyArray<{
    id: string;
    title: string;
    detail?: string;
    tone?: 'wood' | 'sage' | 'rose';
  }>;
}) {
  return (
    <ol className="atelier atelier-beats">
      {items.map((item) => (
        <li key={item.id} className={`is-${item.tone ?? 'wood'}`}>
          <strong>{item.title}</strong>
          {item.detail !== undefined ? <p>{item.detail}</p> : null}
        </li>
      ))}
    </ol>
  );
}
