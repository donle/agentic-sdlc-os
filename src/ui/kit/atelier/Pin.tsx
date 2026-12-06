/**
 * @file Pin.tsx
 * @description 数量别针，贴在标题旁边。
 */

export function Pin({ count }: { count: number }) {
  return <span className="atelier atelier-pin">{count}</span>;
}
