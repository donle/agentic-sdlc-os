/**
 * @file deskBeat.ts
 * @description 把一条协作记录翻译成工位动作和两句人话：做了什么、交回了什么。
 */

import type { DeskPose } from '../../kit/World.tsx';
import type { PmCoordinationNodeDto } from '../types.ts';
import { personaFor } from './agentPersona.ts';
import { truncate } from './display.ts';
import { humanizeText } from './plainLanguage.ts';

export type TalkMotion = 'pass' | 'talk' | 'spark' | 'wait' | 'cheer' | 'note';

export interface BeatView {
  readonly did: string;
  readonly handed: string;
  readonly conflict: string;
  readonly fromPose: DeskPose;
  readonly toPose: DeskPose;
  readonly tone: 'warm' | 'rose' | 'sage';
  readonly glyph: string;
  readonly motion: TalkMotion;
}

function shortConflict(raw?: string): string {
  const text = humanizeText(raw).replace(/\s+/g, ' ').trim();
  if (!text) {
    return '';
  }
  const sentence = text.split(/[。！？]/)[0] ?? text;
  return truncate(sentence, 42);
}

function samePerson(roleA: string, roleB: string): boolean {
  if (roleA === roleB) {
    return true;
  }
  const pm = roleA === 'PM_AGENT' || roleA === 'SUPERVISOR_AGENT';
  const otherPm = roleB === 'PM_AGENT' || roleB === 'SUPERVISOR_AGENT';
  return pm && otherPm;
}

export function beatForNode(node: PmCoordinationNodeDto): BeatView {
  const persona = personaFor(node.stageId);
  const conflict = shortConflict(node.conflictPoint);

  switch (node.kind) {
    case 'PROPOSAL_INTAKE':
      return {
        did: '记下项目目标',
        handed: '',
        conflict: '',
        fromPose: 'write',
        toPose: 'write',
        tone: 'warm',
        glyph: '🌱',
        motion: 'note',
      };
    case 'DISPATCH':
      return {
        did: persona.doingLine,
        handed: '',
        conflict: '',
        fromPose: 'handoff',
        toPose: 'receive',
        tone: 'warm',
        glyph: '📨',
        motion: 'pass',
      };
    case 'RETURN':
      return {
        did: persona.didLine,
        handed: persona.handoffLabel,
        conflict: '',
        fromPose: 'handoff',
        toPose: 'receive',
        tone: 'sage',
        glyph: '📦',
        motion: 'pass',
      };
    case 'REVIEW_PASS':
      return {
        did: persona.didLine,
        handed: persona.handoffLabel,
        conflict: '',
        fromPose: 'cheer',
        toPose: 'cheer',
        tone: 'sage',
        glyph: '✅',
        motion: 'cheer',
      };
    case 'FEEDBACK':
      return {
        did: persona.clashLine,
        handed: '',
        conflict,
        fromPose: 'argue',
        toPose: 'argue',
        tone: 'rose',
        glyph: '⚡',
        motion: 'spark',
      };
    case 'RELAY':
      return {
        did: persona.clashLine,
        handed: '',
        conflict,
        fromPose: 'argue',
        toPose: 'argue',
        tone: 'rose',
        glyph: '💬',
        motion: 'talk',
      };
    case 'ESCALATE':
      return {
        did: persona.didLine,
        handed: persona.handoffLabel,
        conflict: conflict || '等你选一边',
        fromPose: 'wait',
        toPose: 'wait',
        tone: 'rose',
        glyph: '✋',
        motion: 'wait',
      };
    case 'HUMAN_DECISION':
      return {
        did: node.chosenOptionTitle
          ? truncate(humanizeText(node.chosenOptionTitle), 22)
          : '按你的决定往下走',
        handed: persona.handoffLabel,
        conflict: '',
        fromPose: 'cheer',
        toPose: 'cheer',
        tone: 'sage',
        glyph: '🎯',
        motion: 'cheer',
      };
  }
}

export function restingPose(opts: {
  hasSnap: boolean;
  pending: boolean;
  approved: boolean;
  isPm: boolean;
}): DeskPose {
  if (opts.pending) {
    return 'wait';
  }
  if (!opts.hasSnap) {
    return 'idle';
  }
  if (!opts.approved) {
    return opts.isPm ? 'write' : 'work';
  }
  return 'idle';
}

export function poseOnDesk(
  role: string,
  node: PmCoordinationNodeDto | null,
  fallback: DeskPose,
): DeskPose {
  if (!node) {
    return fallback;
  }
  const beat = beatForNode(node);
  const from = samePerson(node.fromRole, role);
  const to = samePerson(node.toRole, role);
  if (from) {
    return beat.fromPose;
  }
  if (to) {
    return beat.toPose;
  }
  if (personaFor(node.stageId).role === role) {
    return beat.fromPose;
  }
  if (role === 'PM_AGENT' && (node.fromRole === 'HUMAN' || node.toRole === 'HUMAN')) {
    return beat.toPose;
  }
  return 'idle';
}
