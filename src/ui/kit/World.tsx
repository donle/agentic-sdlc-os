/**
 * @file World.tsx
 * @description 暖光工作室世界：把岗位画成坐在自己桌子前的人。
 * 动作按协作节拍切换（待命、接到活、动手、争执、交回、举手、高兴），
 * 每张桌子上的道具动画各不相同。文字只走 WorkSlip：做了什么、交回了什么。
 */

import { useState, type CSSProperties, type ReactNode } from 'react';

export type DeskCraft = 'ledger' | 'sketch' | 'blueprint' | 'code' | 'check' | 'chart';

export type DeskPose =
  'idle' | 'receive' | 'work' | 'argue' | 'handoff' | 'wait' | 'cheer' | 'write';

function CraftProp({ craft, pose }: { craft: DeskCraft; pose: DeskPose }) {
  if (craft === 'sketch') {
    return (
      <span className="life-craft life-craft--sketch" aria-hidden="true">
        <svg viewBox="0 0 64 40">
          <rect x="6" y="4" width="36" height="32" rx="2" className="life-sheet" />
          <path className="life-pen-stroke" d="M12 12 h20 M12 18 h16 M12 24 h12" />
          <rect x="30" y="10" width="8" height="14" rx="1" className="life-pen-stroke" />
          <path className="life-pen" d="M44 30 l10 -16" />
        </svg>
      </span>
    );
  }
  if (craft === 'blueprint') {
    return (
      <span className="life-craft life-craft--blueprint" aria-hidden="true">
        <svg viewBox="0 0 64 40">
          <rect x="4" y="6" width="18" height="12" rx="1.5" />
          <rect x="40" y="22" width="18" height="12" rx="1.5" />
          <path className="life-blueprint-link" d="M22 12 H34 V28 H40" />
        </svg>
      </span>
    );
  }
  if (craft === 'code') {
    return (
      <span className="life-craft life-craft--code" aria-hidden="true">
        <i />
        <i />
        <i />
        <b />
      </span>
    );
  }
  if (craft === 'check') {
    return (
      <span
        className={`life-craft life-craft--check ${pose === 'argue' ? 'is-failing' : ''}`}
        aria-hidden="true"
      >
        <i />
        <i />
        <i />
      </span>
    );
  }
  if (craft === 'chart') {
    return (
      <span className="life-craft life-craft--chart" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
      </span>
    );
  }
  return (
    <span
      className={`life-craft life-craft--ledger ${pose === 'cheer' ? 'is-stamped' : ''}`}
      aria-hidden="true"
    >
      <i />
      <i />
      <i />
      <b />
    </span>
  );
}

export function OfficeRoom({
  children,
  className = '',
  compact = false,
  replaying = false,
  focused = false,
}: {
  children: ReactNode;
  className?: string;
  compact?: boolean;
  replaying?: boolean;
  focused?: boolean;
}) {
  return (
    <div
      className={`life-room ${compact ? 'is-compact' : ''} ${replaying ? 'is-replaying' : ''} ${focused ? 'has-focus' : ''} ${className}`.trim()}
    >
      <div className="life-window" aria-hidden="true">
        <span />
        <span />
      </div>
      <div className="life-plant life-plant--left" aria-hidden="true" />
      <div className="life-plant life-plant--right" aria-hidden="true" />
      <div className="life-rug" aria-hidden="true" />
      {children}
    </div>
  );
}

export function WorkSlip({
  did,
  handed,
  conflict,
  tone = 'warm',
}: {
  did: string;
  handed?: string;
  conflict?: string;
  tone?: 'warm' | 'rose' | 'sage';
}) {
  return (
    <div className={`life-slip life-slip--${tone} ${conflict ? 'has-conflict' : ''}`}>
      <p className="life-slip-line">
        <span>做了</span>
        <strong>{did}</strong>
      </p>
      <p className="life-slip-line">
        <span>交回</span>
        <strong className={handed ? '' : 'is-pending'}>{handed || '还没交回'}</strong>
      </p>
      {conflict ? (
        <p className="life-slip-conflict">
          <i aria-hidden="true" />
          <span>{conflict}</span>
        </p>
      ) : null}
    </div>
  );
}

export interface TalkPerson {
  readonly name: string;
  readonly emoji: string;
  readonly accent: string;
  readonly wash: string;
}

export type TalkMotion = 'pass' | 'talk' | 'spark' | 'wait' | 'cheer' | 'note';

/** 两个人之间的一句话。底色跟着各自的工位走，中间的符号会轻轻动。 */
export function TalkBeat({
  from,
  to,
  glyph,
  motion = 'note',
  said,
  brought,
  clash,
  compact = false,
}: {
  from: TalkPerson;
  to?: TalkPerson;
  glyph: string;
  motion?: TalkMotion;
  said: string;
  brought?: string;
  clash?: string;
  compact?: boolean;
}) {
  const solo = to === undefined || to.name === from.name;
  const reply = to ?? from;
  if (compact) {
    return (
      <div className={`life-talk is-compact is-${motion}`}>
        <span className="life-talk-line">
          <span
            className="life-talk-who"
            style={{ '--who': from.accent, background: from.wash } as CSSProperties}
          >
            <i aria-hidden="true">{from.emoji}</i>
            {from.name}
          </span>
          <span className={`life-talk-glyph is-${motion}`} aria-hidden="true">
            {glyph}
          </span>
          {solo ? null : (
            <span
              className="life-talk-who"
              style={{ '--who': reply.accent, background: reply.wash } as CSSProperties}
            >
              <i aria-hidden="true">{reply.emoji}</i>
              {reply.name}
            </span>
          )}
          <strong className="life-talk-said">{said}</strong>
          {brought ? (
            <span
              className="life-talk-brought"
              style={{ background: reply.wash, color: reply.accent }}
            >
              {brought}
            </span>
          ) : null}
        </span>
        {clash ? <span className="life-talk-clash">{clash}</span> : null}
      </div>
    );
  }
  return (
    <div className={`life-talk is-${motion}`}>
      <div className="life-talk-people">
        <span
          className="life-talk-who"
          style={{ '--who': from.accent, background: from.wash } as CSSProperties}
        >
          <i aria-hidden="true">{from.emoji}</i>
          {from.name}
        </span>
        <span className={`life-talk-glyph is-${motion}`} aria-hidden="true">
          {glyph}
        </span>
        {solo ? null : (
          <span
            className="life-talk-who"
            style={{ '--who': reply.accent, background: reply.wash } as CSSProperties}
          >
            <i aria-hidden="true">{reply.emoji}</i>
            {reply.name}
          </span>
        )}
      </div>
      <div className="life-talk-lines">
        <p style={{ background: from.wash, borderColor: from.accent }}>
          <span>{solo ? '记下' : '说'}</span>
          <strong>{said}</strong>
        </p>
        {brought ? (
          <p className="is-back" style={{ background: reply.wash, borderColor: reply.accent }}>
            <span>交回</span>
            <strong>{brought}</strong>
          </p>
        ) : null}
        {clash ? (
          <p className="is-clash">
            <span>争执</span>
            <strong>{clash}</strong>
          </p>
        ) : null}
      </div>
    </div>
  );
}

export function DeskStation({
  name,
  role,
  avatarSrc,
  fallback,
  accent,
  craft,
  pose,
  beatKey = 'rest',
  paper,
  paperHot = false,
  spotlight = false,
  waiting = false,
  hub = false,
  layout = 'anchor',
  onClick,
  title,
  className = '',
  style,
}: {
  name: string;
  role: string;
  avatarSrc: string;
  fallback: string;
  accent: string;
  craft: DeskCraft;
  pose: DeskPose;
  beatKey?: string;
  paper?: string;
  paperHot?: boolean;
  spotlight?: boolean;
  waiting?: boolean;
  hub?: boolean;
  layout?: 'anchor' | 'inline';
  onClick?: () => void;
  title?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  const showCraft = pose === 'work' || pose === 'write' || pose === 'receive' || pose === 'argue';
  const stationClass =
    `life-station ${layout === 'anchor' ? 'is-anchor' : 'is-inline'} ${hub ? 'is-hub' : ''} ${spotlight ? 'is-spotlight' : ''} ${waiting ? 'is-waiting' : ''} life-pose--${pose} ${className}`.trim();
  const stationStyle = { ...style, '--life-accent': accent } as CSSProperties;
  const label = `${name}，${role}`;

  const scene = (
    <>
      <div className="life-diorama">
        <span className="life-lamp" aria-hidden="true">
          <i className="life-lamp-shade" />
          <i className="life-lamp-glow" />
        </span>
        <span className="life-chair" aria-hidden="true" />
        <span className="life-sitter" aria-hidden="true">
          {!imgFailed ? (
            <img src={avatarSrc} alt="" onError={() => setImgFailed(true)} />
          ) : (
            <em>{fallback}</em>
          )}
          <i className="life-hand" />
        </span>
        <span className="life-desktop" aria-hidden="true">
          <span className="life-desktop-grain" />
          {showCraft ? (
            <span key={beatKey}>
              <CraftProp craft={craft} pose={pose} />
            </span>
          ) : null}
          {paper ? (
            <span
              className={`life-desk-paper ${paperHot ? 'is-hot' : ''} ${pose === 'handoff' ? 'is-lifting' : ''}`}
            >
              {paper}
            </span>
          ) : null}
          {pose === 'receive' ? <span key={`in-${beatKey}`} className="life-incoming" /> : null}
          <span className="life-mug">
            <i className="life-steam" />
          </span>
        </span>
        <span className="life-desk-lip" aria-hidden="true" />
        {pose === 'argue' ? <span className="life-spark" aria-hidden="true" /> : null}
        {pose === 'cheer' ? (
          <span className="life-confetti" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        ) : null}
      </div>
      <div className="life-nameplate">
        <strong>{name}</strong>
        <em>{role}</em>
      </div>
    </>
  );

  if (onClick) {
    return (
      <button
        type="button"
        className={stationClass}
        style={stationStyle}
        onClick={onClick}
        title={title}
        aria-label={label}
      >
        {scene}
      </button>
    );
  }

  return (
    <div className={stationClass} style={stationStyle} title={title} aria-label={label}>
      {scene}
    </div>
  );
}
