/**
 * @file AnimeStudioStage.tsx
 * @description 首页「暖光动漫工作室」立体空间流转舞台：
 * - 以日系手绘阳光工作室为实景底图（/assets/studio/studio-floor.png）；
 * - 团队伙伴沿着工作室环绕动线自然就座，用带方向箭头的流光曲线与飞行小包裹直观展现流转关系；
 * - 等你确认或正在说话的同事头顶会浮出漫画对话气泡；
 * - 支持「▶ 播放协作过程」与「⚡ 看分歧瞬间」，把原本枯燥的线性文字变成活起来的动画剧场。
 */

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { moodFromState, personaFor, type AgentMood } from '../lib/agentPersona.ts';
import { beatForNode } from '../lib/deskBeat.ts';
import { truncate } from '../lib/display.ts';
import { chineseRoleName } from '../lib/plainLanguage.ts';
import type { DashboardStateDto, PmCoordinationNodeDto, SnapshotRecordDto } from '../types.ts';
import { Buddy } from './Buddy.tsx';

interface SeatCoord {
  readonly x: number;
  readonly y: number;
  readonly bubbleSide: 'bottom' | 'top';
}

const STANDARD_SEATS: Readonly<Record<string, SeatCoord>> = {
  STAGE_1_PM: { x: 16, y: 28, bubbleSide: 'bottom' },
  STAGE_2_PD: { x: 50, y: 21, bubbleSide: 'bottom' },
  STAGE_3A_TECH_SPEC: { x: 84, y: 28, bubbleSide: 'bottom' },
  STAGE_3B_ENGINEER: { x: 82, y: 74, bubbleSide: 'top' },
  STAGE_4_QA: { x: 50, y: 80, bubbleSide: 'top' },
  STAGE_5_DA: { x: 18, y: 74, bubbleSide: 'top' },
};

function computeSeats(pipeline: ReadonlyArray<string>): Map<string, SeatCoord> {
  const map = new Map<string, SeatCoord>();
  const allStandard = pipeline.length <= 6 && pipeline.every((id) => Boolean(STANDARD_SEATS[id]));
  if (allStandard) {
    for (const id of pipeline) {
      map.set(id, STANDARD_SEATS[id]);
    }
    return map;
  }
  const n = Math.max(1, pipeline.length);
  pipeline.forEach((id, i) => {
    const angle = -Math.PI * 0.78 + (i / n) * Math.PI * 2;
    const x = Math.round(50 + 34 * Math.cos(angle));
    const y = Math.round(50 + 29 * Math.sin(angle));
    map.set(id, { x, y, bubbleSide: y < 48 ? 'bottom' : 'top' });
  });
  return map;
}

function buildCurve(a: SeatCoord, b: SeatCoord): { path: string; mx: number; my: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const cx = (a.x + b.x) / 2 - dy * 0.14;
  const cy = (a.y + b.y) / 2 + dx * 0.1;
  const mx = 0.25 * a.x + 0.5 * cx + 0.25 * b.x;
  const my = 0.25 * a.y + 0.5 * cy + 0.25 * b.y;
  return { path: `M ${a.x} ${a.y} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${b.x} ${b.y}`, mx, my };
}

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

function resolveStageForRole(role: string, pipeline: ReadonlyArray<string>): string | null {
  const p = personaFor(role);
  if (p.stageId && pipeline.includes(p.stageId)) {
    return p.stageId;
  }
  if (pipeline.includes(role)) {
    return role;
  }
  if (role.includes('PM') || role.includes('SUPERVISOR')) {
    return pipeline[0] ?? null;
  }
  return null;
}

export function AnimeStudioStage({
  state,
  nodes,
  onInspectStage,
  onOpenDialogues,
  titleAs: TitleTag = 'h1',
}: {
  state: DashboardStateDto;
  nodes: ReadonlyArray<PmCoordinationNodeDto>;
  onInspectStage: (stageId: string, snapshotId?: string) => void;
  onOpenDialogues: (stageId?: string) => void;
  /** 页面里已有 h1 时，可把演示标题降为 h2，避免重复的一级标题。 */
  titleAs?: 'h1' | 'h2';
}) {
  const run = state.run;
  const pipeline = state.stagePipelineOrder ?? [];
  const [replaying, setReplaying] = useState(false);
  const [cursor, setCursor] = useState<number>(Math.max(0, nodes.length - 1));
  const [showReplayBar, setShowReplayBar] = useState(false);

  useEffect(() => {
    setReplaying(false);
    setShowReplayBar(false);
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
    }, 2000);
    return () => window.clearInterval(timer);
  }, [replaying, nodes.length]);

  const seats = useMemo(() => computeSeats(pipeline), [pipeline]);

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

  const firstConflictIndex = useMemo(
    () => nodes.findIndex((n) => Boolean(n.conflictPoint)),
    [nodes],
  );

  const conflictPair = useMemo(() => {
    if (firstConflictIndex < 0) {
      return null;
    }
    const node = nodes[firstConflictIndex];
    const fromStage = resolveStageForRole(node.fromRole, pipeline) ?? node.stageId;
    const toStage =
      resolveStageForRole(node.toRole, pipeline) ??
      (fromStage === pipeline[0] ? node.stageId : pipeline[0]);
    if (!fromStage || !toStage || fromStage === toStage) {
      return null;
    }
    const a = seats.get(fromStage);
    const b = seats.get(toStage);
    if (!a || !b) {
      return null;
    }
    return { node, index: firstConflictIndex, curve: buildCurve(a, b) };
  }, [firstConflictIndex, nodes, pipeline, seats]);

  if (!run) {
    return null;
  }

  let doneCount = 0;
  for (const sid of pipeline) {
    const snap = activeSnapsByStage.get(sid);
    if (
      run.status === 'COMPLETED' ||
      (snap && (snap.state === 'APPROVED' || snap.state === 'AUTO_APPROVED_LOW_RISK'))
    ) {
      doneCount += 1;
    }
  }

  const waitingStageId = Array.from(pendingStageSet)[0] ?? null;
  const activeNode = nodes[cursor] ?? null;
  const activeBeat = activeNode ? beatForNode(activeNode) : null;

  const replayFromStage =
    showReplayBar && activeNode
      ? (resolveStageForRole(activeNode.fromRole, pipeline) ?? activeNode.stageId)
      : null;
  const replayToStage =
    showReplayBar && activeNode
      ? (resolveStageForRole(activeNode.toRole, pipeline) ?? activeNode.stageId)
      : null;
  const replayCurve =
    replayFromStage && replayToStage && replayFromStage !== replayToStage
      ? (() => {
          const a = seats.get(replayFromStage);
          const b = seats.get(replayToStage);
          return a && b ? buildCurve(a, b) : null;
        })()
      : null;

  const bubbleStageId = showReplayBar
    ? (replayFromStage ?? activeNode?.stageId ?? null)
    : (waitingStageId ?? run.currentStageId ?? pipeline[pipeline.length - 1] ?? null);

  const focusPersona = personaFor(waitingStageId ?? run.currentStageId);
  const subtitle =
    run.status === 'COMPLETED' && pendingStageSet.size === 0
      ? `全部 ${pipeline.length} 位伙伴都交卷啦，点任意头像看各自成果`
      : pendingStageSet.size > 0
        ? `${doneCount} 人已交卷，${focusPersona.personName}正举手等你确认`
        : `正在第 ${Math.min(doneCount + 1, pipeline.length)}/${pipeline.length} 站，${focusPersona.personName}正在${focusPersona.doingLine}`;

  const togglePlay = () => {
    if (nodes.length === 0) {
      return;
    }
    if (!replaying) {
      setShowReplayBar(true);
      if (cursor >= nodes.length - 1) {
        setCursor(0);
      }
      setReplaying(true);
    } else {
      setReplaying(false);
    }
  };

  const jumpToConflict = () => {
    if (firstConflictIndex < 0) {
      return;
    }
    setReplaying(false);
    setShowReplayBar(true);
    setCursor(firstConflictIndex);
  };

  return (
    <section className="cz-stage" aria-label="暖光动漫工作室空间舞台">
      <div className="cz-stage-bg" aria-hidden="true">
        <img src="/assets/studio/studio-floor.png" alt="" />
        <div className="cz-stage-scrim" />
      </div>

      {/* 顶部悬浮毛玻璃条 */}
      <header className="cz-stage-top">
        <div className="cz-stage-title-group">
          <span className="cz-stage-kicker">
            <span className="cz-dot is-busy" aria-hidden="true" />
            <span>{subtitle}</span>
          </span>
          <TitleTag className="cz-stage-title">{run.title}</TitleTag>
        </div>
        <div className="cz-stage-controls">
          {nodes.length > 0 ? (
            <button
              type="button"
              className={`cz-btn-soft ${replaying ? 'is-playing' : ''}`}
              onClick={togglePlay}
            >
              {replaying ? '⏸ 暂停播放' : '▶ 播放协作过程'}
            </button>
          ) : null}
          {conflictPair ? (
            <button type="button" className="cz-btn-soft" onClick={jumpToConflict}>
              ⚡ 看分歧瞬间
            </button>
          ) : null}
          <button type="button" className="cz-btn-soft" onClick={() => onOpenDialogues()}>
            💬 查看 Agent 对话 →
          </button>
        </div>
      </header>

      {/* 桌面端：空间流转路线图 + 动漫角色工位浮岛 */}
      <div className="cz-stage-canvas">
        <svg
          className="cz-stage-svg"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <marker
              id="czArrDone"
              viewBox="0 0 8 8"
              refX="6"
              refY="4"
              markerWidth="3.5"
              markerHeight="3.5"
              orient="auto"
            >
              <path d="M1 1 L7 4 L1 7 Z" fill="#2f855a" />
            </marker>
            <marker
              id="czArrHot"
              viewBox="0 0 8 8"
              refX="6"
              refY="4"
              markerWidth="4"
              markerHeight="4"
              orient="auto"
            >
              <path d="M1 1 L7 4 L1 7 Z" fill="#dd6338" />
            </marker>
            <marker
              id="czArrIdle"
              viewBox="0 0 8 8"
              refX="6"
              refY="4"
              markerWidth="3.2"
              markerHeight="3.2"
              orient="auto"
            >
              <path d="M1 1 L7 4 L1 7 Z" fill="rgba(98,86,74,0.45)" />
            </marker>
          </defs>

          {pipeline.slice(0, -1).map((fromId, idx) => {
            const toId = pipeline[idx + 1];
            const a = seats.get(fromId);
            const b = seats.get(toId);
            if (!a || !b) {
              return null;
            }
            const { path } = buildCurve(a, b);
            const fromSnap = activeSnapsByStage.get(fromId);
            const isFromDone =
              run.status === 'COMPLETED' ||
              (Boolean(fromSnap) &&
                (fromSnap?.state === 'APPROVED' || fromSnap?.state === 'AUTO_APPROVED_LOW_RISK'));
            const isToWaiting = pendingStageSet.has(toId) || run.currentStageId === toId;
            const isHot = isFromDone && isToWaiting && run.status !== 'COMPLETED';

            return (
              <g key={`${fromId}->${toId}`}>
                <path
                  d={path}
                  fill="none"
                  stroke={isHot ? '#dd6338' : isFromDone ? '#2f855a' : 'rgba(98,86,74,0.32)'}
                  strokeWidth={isHot ? 0.65 : isFromDone ? 0.5 : 0.35}
                  strokeDasharray={isFromDone ? undefined : '1.4 1.2'}
                  markerEnd={
                    isHot ? 'url(#czArrHot)' : isFromDone ? 'url(#czArrDone)' : 'url(#czArrIdle)'
                  }
                />
                {isHot || isFromDone ? (
                  <circle r={isHot ? '0.95' : '0.6'} fill={isHot ? '#dd6338' : '#48b580'}>
                    <animateMotion
                      dur={isHot ? '1.8s' : '3.2s'}
                      repeatCount="indefinite"
                      path={path}
                    />
                  </circle>
                ) : null}
              </g>
            );
          })}

          {conflictPair ? (
            <path
              d={conflictPair.curve.path}
              fill="none"
              stroke="rgba(199, 66, 56, 0.55)"
              strokeWidth="0.45"
              strokeDasharray="1.3 1.1"
            />
          ) : null}

          {replayCurve ? (
            <g>
              <path
                d={replayCurve.path}
                fill="none"
                stroke="#dd6338"
                strokeWidth="0.85"
                markerEnd="url(#czArrHot)"
              />
              <circle r="1.3" fill="#fffdf9" stroke="#dd6338" strokeWidth="0.45">
                <animateMotion dur="1.15s" repeatCount="indefinite" path={replayCurve.path} />
              </circle>
            </g>
          ) : null}
        </svg>

        {conflictPair && !showReplayBar ? (
          <button
            type="button"
            className="cz-conflict-pin"
            style={{ left: `${conflictPair.curve.mx}%`, top: `${conflictPair.curve.my}%` }}
            onClick={jumpToConflict}
            title="点我看当时大家在争什么"
          >
            ⚡ 曾有分歧
          </button>
        ) : null}

        {pipeline.map((stageId, idx) => {
          const coord = seats.get(stageId) ?? { x: 50, y: 50, bubbleSide: 'bottom' };
          const persona = personaFor(stageId);
          const snap = activeSnapsByStage.get(stageId);
          const isWaiting = pendingStageSet.has(stageId);
          const isDone =
            run.status === 'COMPLETED' ||
            (Boolean(snap) &&
              (snap?.state === 'APPROVED' || snap?.state === 'AUTO_APPROVED_LOW_RISK'));
          const isCurrent = run.currentStageId === stageId && run.status !== 'COMPLETED';
          const isSpeaking = bubbleStageId === stageId;

          let mood: AgentMood = 'idle';
          if (showReplayBar && isSpeaking && activeBeat) {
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
          } else if (isCurrent) {
            mood = 'working';
          }

          let speechText = '';
          if (showReplayBar && isSpeaking && activeBeat) {
            speechText = activeBeat.conflict
              ? `分歧：${truncate(activeBeat.conflict, 24)}`
              : `${activeBeat.did}${activeBeat.handed ? ` · 交出${activeBeat.handed}` : ''}`;
          } else if (!showReplayBar && isSpeaking) {
            if (isWaiting) {
              speechText = `${persona.paperLabel}好啦，点下面就能确认哦！`;
            } else if (run.status === 'COMPLETED') {
              speechText = '全部交付完啦，随时点我头像看详情！';
            } else {
              speechText = `正在${persona.doingLine}…`;
            }
          }

          const tagLabel = isWaiting
            ? `${persona.paperLabel} · 等你`
            : isDone
              ? `${persona.paperLabel} ✓`
              : snap
                ? `${persona.paperLabel} · 已写好`
                : '排队中';

          return (
            <div
              key={stageId}
              className={`cz-stage-seat ${isSpeaking ? 'is-speaking' : ''}`}
              style={{ left: `${coord.x}%`, top: `${coord.y}%` } as CSSProperties}
            >
              {speechText ? (
                <div
                  className={`cz-speech cz-speech--${coord.bubbleSide} ${isWaiting ? 'is-hot' : ''}`}
                >
                  <span>{speechText}</span>
                </div>
              ) : null}
              <button
                type="button"
                className={`cz-stage-node ${isDone && !isWaiting ? 'is-done' : ''} ${isWaiting ? 'is-waiting' : ''} ${isSpeaking && showReplayBar ? 'is-spotlight' : ''}`}
                onClick={() => onInspectStage(stageId, snap?.snapshotId)}
                title={`点开看${persona.personName}的成果与交流记录`}
              >
                <span className="cz-stage-step">{isDone && !isWaiting ? '✓' : idx + 1}</span>
                <Buddy roleOrStage={stageId} mood={mood} size={56} delay={idx * 0.35} />
                <span className="cz-stage-meta">
                  <strong>
                    {persona.personName} · {shortDuty(stageId, persona.codename)}
                  </strong>
                  <small>{tagLabel}</small>
                </span>
              </button>
            </div>
          );
        })}
      </div>

      {/* 移动端：自动变成 2 列动漫卡片网 */}
      <div className="cz-stage-mobile">
        {pipeline.map((stageId, idx) => {
          const persona = personaFor(stageId);
          const snap = activeSnapsByStage.get(stageId);
          const isWaiting = pendingStageSet.has(stageId);
          const isDone =
            run.status === 'COMPLETED' ||
            (Boolean(snap) &&
              (snap?.state === 'APPROVED' || snap?.state === 'AUTO_APPROVED_LOW_RISK'));
          return (
            <button
              key={stageId}
              type="button"
              className={`cz-stage-node ${isDone && !isWaiting ? 'is-done' : ''} ${isWaiting ? 'is-waiting' : ''}`}
              onClick={() => onInspectStage(stageId, snap?.snapshotId)}
            >
              <span className="cz-stage-step">{isDone && !isWaiting ? '✓' : idx + 1}</span>
              <Buddy
                roleOrStage={stageId}
                mood={isWaiting ? 'waiting' : isDone ? 'celebrating' : 'idle'}
                size={48}
              />
              <span className="cz-stage-meta">
                <strong>{persona.personName}</strong>
                <small>
                  {isWaiting
                    ? '等你确认'
                    : isDone
                      ? `${persona.paperLabel} ✓`
                      : shortDuty(stageId, persona.codename)}
                </small>
              </span>
            </button>
          );
        })}
      </div>

      {/* 底部回放悬浮条 */}
      {showReplayBar && activeNode && activeBeat ? (
        <div className="cz-stage-replay-dock">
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
            <button
              type="button"
              className="cz-dock-close"
              onClick={() => {
                setReplaying(false);
                setShowReplayBar(false);
              }}
            >
              收起
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
