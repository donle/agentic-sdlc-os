/**
 * @file Kbd.tsx
 * @description 键盘帽，用来标快捷键。
 */

import type { ReactNode } from 'react';

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="atelier atelier-kbd">{children}</kbd>;
}
