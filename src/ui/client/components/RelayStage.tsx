/**
 * @file RelayStage.tsx
 * @description 首页「小队交付接力舞台」：
 * 用手绘小伙伴排成一排，动态展示当前项目交到了谁手里、谁已经做完、谁在举手等你点头；
 * 带有一个正在沿着进度轨道飞行的「交付小包裹」动画，以及一键「▶ 看大家怎么交接的」舞台回放。
 */

import { useEffect, useMemo, useState } from 'react';
import { moodFromState, personaFor, type AgentMood } from '../lib/agentPersona.ts';
import { beatForNode } from '../lib/deskBeat.ts';
import { chineseRoleName } from '../lib/plainLanguage.ts';
import type { DashboardStateDto, PmCoordinationNodeDto, SnapshotRecordDto } from '../types.ts';
import { Buddy } from './Buddy.tsx';

function shortDuty(stageId: string, fallbackTitle: string): string {
  switch (stageId) {
    case 'STAGE_1_PM':
      return '理需求';
    case 'STAGE_2_PD':
      return '画界面';
    case 'STAGE_3A_TECH_SPEC':
      return '定技术';
    case 'STAGE_3B_ENGINEER':
      return '写代码';
    case 'STAGE_4_QA':
      return '做验收';
    case 'STAGE_5_DA':
      return '看效果';
    default:
      return fallbackTitle.slice(0, 6) || '推进中';
  }
}

export function RelayStage({
  state,
  nodes,
  onInspectStage,
  onOpenProcess,
}: {
  state: DashboardStateDto;
  nodes: ReadonlyArray<PmCoordinationNodeDto>;
  onInspectStage: (stageId: string, snapshotId?: string) => void;
  onOpenProcess: () => void;
}) {
  const run = state.run;
  const pipeline = state.stagePipelineOrder ?? [];
  const [replaying, setReplaying] = useState(false);
  const [cursor, setCursor] = useState<number>(Math.max(0, nodes.length - 1));

  useEffect(() => {
    setReplaying(false);
    setCursor(Math.max(0, nodes.length - 1));
  }, [run?.runId, run?.activeBranchId, nodes.length]);

  useEffect(() => {
    if (!replaying || nodes.length === 0) {
      return;
    }
    const timer = window.setInterval(() => {
      setCursor((prev) => {
        if (prev + 1 >= nodes.length) {
          setReplaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, 1800);
    return () => window.clearInterval(timer);
  }, [replaying, nodes.length]);

  const activeSnapsByStage = useMemo(() => {
    const map = new Map<string, SnapshotRecordDto>();
    if (!run) {
      return map;
    }
    for (const snap of run.snapshots ?? []) {
      if (snap.branchId === run.activeBranchId && snap.state !== 'SUPERSEDED') {
        map.set(snap.stageId, snap);
      }
    }
    return map;
  }, [run]);

  const pendingStageSet = useMemo(() => {
    return new Set(
      (state.notifications ?? [])
        .filter((n) => n.requiresHumanAction && !n.resolved)
        .map((n) => n.stageId),
    );
  }, [state.notifications]);

  if (!run) {
    return null;
  }

  const activeNode = nodes[cursor] ?? null;
  const activeBeat = activeNode ? beatForNode(activeNode) : null;

  let doneCount = 0;
  for (const stageId of pipeline) {
    const snap = activeSnapsByStage.get(stageId);
    if (
      run.status === 'COMPLETED' ||
      (snap && (snap.state === 'APPROVED' || snap.state === 'AUTO_APPROVED_LOW_RISK'))
    ) {
      doneCount += 1;
    }
  }

  const focusStageId = replaying
    ? (activeNode?.stageId ?? run.currentStageId)
    : (Array.from(pendingStageSet)[0] ?? run.currentStageId ?? pipeline[pipeline.length - 1]);
  const focusIdx = Math.max(0, pipeline.indexOf(focusStageId));
  const parcelPercent =
    pipeline.length > 1 ? Math.round(((focusIdx + 0.5) / pipeline.length) * 100) : 50;
  const fillPercent =
    pipeline.length > 0
      ? Math.min(100, Math.round(((replaying ? focusIdx + 1 : doneCount) / pipeline.length) * 100))
      : 0;

  const toggleReplay = () => {
    if (nodes.length === 0) {
      return;
    }
    if (!replaying) {
      if (cursor >= nodes.length - 1) {
        setCursor(0);
      }
      setReplaying(true);
    } else {
      setReplaying(false);
    }
  };

  const focusPersona = personaFor(focusStageId);
  const statusHeadline =
    run.status === 'COMPLETED' && pendingStageSet.size === 0
      ? `${pipeline.length} 步都做完了 · 点任意一位同事看成果`
      : pendingStageSet.size > 0
        ? `已走完 ${doneCount}/${pipeline.length} 步 · 现在停在${focusPersona.personName}这里等你点头`
        : `正在第 ${focusIdx + 1}/${pipeline.length} 步 · ${focusPersona.personName}在忙`;

  return (
    <section className="cz-relay" aria-label="小队接力进度">
      <div className="cz-relay-head">
        <div className="cz-relay-title-wrap">
          <span className="cz-relay-kicker">
            <span className="cz-dot is-busy" aria-hidden="true" />
            <span>{statusHeadline}</span>
          </span>
          <h1 className="cz-relay-title">{run.title}</h1>
        </div>
        <div className="cz-relay-actions">
          {nodes.length > 0 ? (
            <button
              type="button"
              className={`cz-btn-soft ${replaying ? 'is-playing' : ''}`}
              onClick={toggleReplay}
            >
              {replaying ? '⏸ 暂停回放' : '▶ 看大家怎么交接的'}
            </button>
          ) : null}
          <button type="button" className="cz-btn-link" onClick={onOpenProcess}>
            完整协作记录 →
          </button>
        </div>
      </div>

      <div className="cz-relay-track">
        {pipeline.map((stageId, idx) => {
          const persona = personaFor(stageId);
          const snap = activeSnapsByStage.get(stageId);
          const isWaiting = pendingStageSet.has(stageId);
          const isDone =
            run.status === 'COMPLETED' ||
            (Boolean(snap) &&
              (snap?.state === 'APPROVED' || snap?.state === 'AUTO_APPROVED_LOW_RISK'));
          const isSpotlight = replaying && activeNode?.stageId === stageId;

          let mood: AgentMood = 'idle';
          if (isSpotlight && activeBeat) {
            mood =
              activeBeat.tone === 'rose'
                ? 'alert'
                : activeBeat.motion === 'cheer'
                  ? 'celebrating'
                  : 'talking';
          } else if (isWaiting) {
            mood = 'waiting';
          } else if (snap) {
            mood = moodFromState(snap.state);
          } else if (run.currentStageId === stageId && run.status !== 'COMPLETED') {
            mood = 'working';
          }

          const tagText = isWaiting
            ? `${persona.paperLabel} · 等你`
            : isDone
              ? `${persona.paperLabel} ✓`
              : snap
                ? `${persona.paperLabel} · 已写好`
                : '还没轮到';

          return (
            <button
              key={stageId}
              type="button"
              className={`cz-desk ${isDone && !isWaiting ? 'is-done' : ''} ${isWaiting ? 'is-waiting' : ''} ${isSpotlight ? 'is-spotlight' : ''}`}
              onClick={() => onInspectStage(stageId, snap?.snapshotId)}
              title={`点开看${persona.personName}交出的成果`}
            >
              <span className="cz-desk-step">{isDone && !isWaiting ? '✓' : idx + 1}</span>
              <Buddy roleOrStage={stageId} mood={mood} size={58} delay={idx * 0.4} />
              <span className="cz-desk-name">{persona.personName}</span>
              <span className="cz-desk-role">{shortDuty(stageId, persona.codename)}</span>
              <span className="cz-desk-paper">{tagText}</span>
            </button>
          );
        })}
      </div>

      {/* 流动轨道与飞向当前同事的交付包裹 */}
      <div className="cz-relay-flow" aria-hidden="true">
        <div className="cz-relay-rail">
          <div className="cz-relay-rail-fill" style={{ width: `${fillPercent}%` }} />
        </div>
        <div
          className={`cz-parcel-fly ${replaying || pendingStageSet.size > 0 ? 'is-moving' : ''}`}
          style={{ left: `${parcelPercent}%` }}
        >
          <span>{replaying && activeBeat ? activeBeat.glyph : '📦'}</span>
          <span>{focusPersona.paperLabel}</span>
        </div>
      </div>

      {/* 回放时浮出的白话故事条 */}
      {replaying || (nodes.length > 0 && cursor < nodes.length - 1) ? (
        activeNode && activeBeat ? (
          <div className="cz-replay-bar">
            <div className="cz-replay-story">
              <Buddy roleOrStage={activeNode.fromRole} mood="talking" size={34} />
              <div className="cz-replay-story-text">
                <strong>{chineseRoleName(activeNode.fromRole)}</strong>
                {activeNode.toRole && activeNode.toRole !== activeNode.fromRole
                  ? ` → ${chineseRoleName(activeNode.toRole)}`
                  : ''}
                ：{activeBeat.did}
                {activeBeat.handed ? `（交回「${activeBeat.handed}」）` : ''}
                {activeBeat.conflict ? (
                  <span className="cz-replay-clash">分歧：{activeBeat.conflict}</span>
                ) : null}
              </div>
            </div>
            <div className="cz-replay-pager">
              <button
                type="button"
                disabled={cursor <= 0}
                onClick={() => {
                  setReplaying(false);
                  setCursor((c) => Math.max(0, c - 1));
                }}
                aria-label="上一条"
              >
                ‹
              </button>
              <span>
                {cursor + 1} / {nodes.length}
              </span>
              <button
                type="button"
                disabled={cursor >= nodes.length - 1}
                onClick={() => {
                  setReplaying(false);
                  setCursor((c) => Math.min(nodes.length - 1, c + 1));
                }}
                aria-label="下一条"
              >
                ›
              </button>
            </div>
          </div>
        ) : null
      ) : null}
    </section>
  );
}
