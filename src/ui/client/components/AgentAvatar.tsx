/**
 * @file AgentAvatar.tsx
 * @description 拟人化动漫立绘头像包装组件：直接复用高清动漫插画 Buddy，叠加清晰状态小圆点。
 */

import type { CSSProperties } from 'react';
import { personaFor, type AgentMood } from '../lib/agentPersona.ts';
import { Buddy, buddyColor } from './Buddy.tsx';

export type AgentAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

const MOOD_LABEL: Record<AgentMood, string> = {
  idle: '空闲中',
  thinking: '在想办法',
  working: '正在干活',
  cache: '参考了老方案',
  talking: '在沟通',
  retrying: '在返工',
  waiting: '等你看一下',
  celebrating: '已通过',
  alert: '被退回了',
  archived: '旧版本',
};

const DOT_TONE: Partial<Record<AgentMood, string>> = {
  waiting: 'wait',
  celebrating: 'ok',
  alert: 'bad',
  retrying: 'bad',
  working: 'busy',
  thinking: 'busy',
  talking: 'busy',
};

const SIZE_MAP: Record<AgentAvatarSize, number> = {
  xs: 26,
  sm: 36,
  md: 44,
  lg: 60,
  xl: 82,
};

export function AgentAvatar({
  roleOrStage,
  size = 'md',
  mood = 'idle',
  showMoodBadge = false,
  showSpeakingWaves = false,
  className = '',
  title,
}: {
  roleOrStage?: string | null;
  size?: AgentAvatarSize;
  mood?: AgentMood;
  showMoodBadge?: boolean;
  showSpeakingWaves?: boolean;
  className?: string;
  title?: string;
}) {
  const persona = personaFor(roleOrStage);
  const tone = DOT_TONE[mood];
  const style = { '--chip-color': buddyColor(roleOrStage) } as CSSProperties;

  return (
    <span
      className={`buddy-chip buddy-chip--${size} ${className}`.trim()}
      style={style}
      title={title ?? `${persona.personName} · ${persona.roleTitle} · ${MOOD_LABEL[mood]}`}
    >
      <Buddy roleOrStage={roleOrStage} mood={mood} size={SIZE_MAP[size]} />
      {showSpeakingWaves ? <span className="buddy-chip-wave" aria-hidden="true" /> : null}
      {showMoodBadge && tone ? (
        <span className={`buddy-chip-dot is-${tone}`} aria-label={MOOD_LABEL[mood]} />
      ) : null}
    </span>
  );
}
