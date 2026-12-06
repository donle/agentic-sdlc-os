/**
 * @file Bone.tsx
 * @description 骨架占位。内容还没到的时候先占住格子。
 */

export function Bone({ lines = 3 }: { lines?: number }) {
  return (
    <div className="atelier atelier-bone" aria-hidden="true">
      {Array.from({ length: lines }, (_, index) => (
        <i key={index} style={{ width: index === lines - 1 ? '62%' : '100%' }} />
      ))}
    </div>
  );
}
