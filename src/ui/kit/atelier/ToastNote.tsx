/**
 * @file ToastNote.tsx
 * @description 浮在内容上的一条短讯，可以收起。
 */

export function ToastNote({
  title,
  detail,
  tone = 'wood',
  onDismiss,
}: {
  title: string;
  detail?: string;
  tone?: 'wood' | 'sage' | 'rose';
  onDismiss?: () => void;
}) {
  return (
    <div className={`atelier atelier-toast is-${tone}`} role="status">
      <div>
        <strong>{title}</strong>
        {detail !== undefined ? <p>{detail}</p> : null}
      </div>
      {onDismiss !== undefined ? (
        <button type="button" aria-label="收起" onClick={onDismiss}>
          ×
        </button>
      ) : null}
    </div>
  );
}
