/**
 * @file Portrait.tsx
 * @description 圆形头像。有图用图，没有就用两个字。
 */

export function Portrait({
  name,
  src,
  fallback,
}: {
  name: string;
  src?: string;
  fallback?: string;
}) {
  const letters = fallback ?? name.slice(0, 1);
  return (
    <span className="atelier atelier-portrait" title={name}>
      {src ? <img src={src} alt="" /> : <span>{letters}</span>}
    </span>
  );
}
