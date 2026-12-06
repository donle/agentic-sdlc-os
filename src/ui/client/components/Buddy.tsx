/**
 * @file Buddy.tsx
 * @description 动漫立绘「小伙伴」角色组件：
 * 彻底告别简陋线条 SVG，直接展示精美日系赛璐璐动漫角色立绘（/assets/agents/*-studio.jpg 与 /assets/studio/boss-avatar.png），
 * 并用外圈光环、微呼吸/跳跃/脉冲与星光动效表现当前工作情绪。
 */

import { useState, type CSSProperties } from 'react';
import { personaFor, type AgentMood } from '../lib/agentPersona.ts';

export type BuddyLook = 'pm' | 'pd' | 'tl' | 'eng' | 'qa' | 'da' | 'human' | 'custom';

const LOOK_COLORS: Readonly<Record<BuddyLook, string>> = {
  pm: '#dd6338',
  pd: '#d9486b',
  tl: '#2f74b5',
  eng: '#2f855a',
  qa: '#d0841a',
  da: '#7c4da8',
  human: '#475a6b',
  custom: '#4f7a82',
};

export function lookFor(roleOrStage?: string | null): BuddyLook {
  const raw = (roleOrStage ?? '').toUpperCase();
  if (raw === 'HUMAN' || raw === 'USER') {
    return 'human';
  }
  const persona = personaFor(roleOrStage);
  const role = persona.role.toUpperCase();
  if (role.includes('PM') || role.includes('SUPERVISOR')) return 'pm';
  if (role.includes('PD')) return 'pd';
  if (role.includes('TECH')) return 'tl';
  if (role.includes('ENGINEER')) return 'eng';
  if (role.includes('QA')) return 'qa';
  if (role.includes('DA')) return 'da';
  return 'custom';
}

export function buddyColor(roleOrStage?: string | null): string {
  const look = lookFor(roleOrStage);
  if (look === 'custom') {
    return personaFor(roleOrStage).accentColor;
  }
  return LOOK_COLORS[look];
}

const SIZE_PX: Readonly<Record<string, number>> = {
  xs: 26,
  sm: 36,
  md: 46,
  lg: 64,
  xl: 88,
  xxl: 120,
};

export function Buddy({
  roleOrStage,
  mood = 'idle',
  size = 'md',
  className = '',
  title,
  look: lookOverride,
  delay,
}: {
  roleOrStage?: string | null;
  mood?: AgentMood;
  size?: keyof typeof SIZE_PX | number;
  className?: string;
  title?: string;
  look?: BuddyLook;
  delay?: number;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const look = lookOverride ?? lookFor(roleOrStage);
  const persona = personaFor(roleOrStage);
  const isHuman = look === 'human';
  const imgSrc = isHuman ? '/assets/studio/boss-avatar.png' : persona.avatarSrc;
  const color = look === 'custom' ? persona.accentColor : LOOK_COLORS[look];
  const px = typeof size === 'number' ? size : (SIZE_PX[size] ?? 46);
  const label =
    title ?? (isHuman ? '你（团队负责人）' : `${persona.personName} · ${persona.codename}`);
  const seed = delay ?? (persona.personName.charCodeAt(0) % 7) * 0.35;

  return (
    <span
      className={`anime-buddy anime-buddy--${mood} ${className}`.trim()}
      role="img"
      aria-label={label}
      title={label}
      style={
        {
          width: px,
          height: px,
          '--bd-color': color,
          '--bd-delay': `${seed}s`,
        } as CSSProperties
      }
    >
      <span className="anime-buddy-aura" aria-hidden="true" />
      <span className="anime-buddy-frame">
        {!imgFailed ? (
          <img
            src={imgSrc}
            alt={label}
            className="anime-buddy-img"
            loading="lazy"
            onError={() => setImgFailed(true)}
          />
        ) : (
          <span className="anime-buddy-fallback">
            {(isHuman ? '我' : persona.personName).slice(0, 1)}
          </span>
        )}
      </span>
      {mood === 'celebrating' ? (
        <span className="anime-buddy-spark" aria-hidden="true">
          ✦
        </span>
      ) : null}
    </span>
  );
}
