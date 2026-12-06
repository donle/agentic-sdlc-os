/**
 * @file CodeSlip.tsx
 * @description 一小段等宽字。用来展示命令或标识，不能编辑。
 */

export function CodeSlip({ children }: { children: string }) {
  return <pre className="atelier atelier-code">{children}</pre>;
}
