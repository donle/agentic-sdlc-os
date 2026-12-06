/**
 * @file PmHubStudioCanvas.tsx
 * @description 暖光多角色协同工作室互动舞台（纯中文、零工程术语版）：
 * - 产品经理陈工坐镇中央，统筹各位成员协作；
 * - 清晰展示谁和谁正在交流、哪里产生了矛盾点、哪里正在等你审核确认；
 * - 隐藏分支名、风险分、模型名与一切数据结构标识。
 */

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Button, DeskStation, OfficeRoom, TalkBeat, type DeskPose } from '../../kit/index.ts';
import { personaFor, talkFace } from '../lib/agentPersona.ts';
import { beatForNode, poseOnDesk, restingPose } from '../lib/deskBeat.ts';
import type { DashboardStateDto, PmCoordinationNodeDto, SnapshotRecordDto } from '../types.ts';

interface DeskCoords {
  readonly x: number;
  readonly y: number;
  readonly slot: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right';
}

const HUB_COORDS = { x: 50, y: 46 };

const SPECIALIST_SLOTS: Readonly<Record<string, DeskCoords>> = {
  STAGE_2_PD: { x: 16, y: 20, slot: 'top-left' },
  STAGE_3A_TECH_SPEC: { x: 84, y: 20, slot: 'top-right' },
  STAGE_3B_ENGINEER: { x: 16, y: 78, slot: 'bottom-left' },
  STAGE_4_QA: { x: 50, y: 84, slot: 'bottom-center' },
  STAGE_5_DA: { x: 84, y: 78, slot: 'bottom-right' },
};

const FALLBACK_COORDS: ReadonlyArray<DeskCoords> = [
  { x: 17, y: 23, slot: 'top-left' },
  { x: 83, y: 23, slot: 'top-right' },
  { x: 17, y: 78, slot: 'bottom-left' },
  { x: 50, y: 85, slot: 'bottom-center' },
  { x: 83, y: 78, slot: 'bottom-right' },
];

function buildCurvedPath(x1: number, y1: number, x2: number, y2: number): string {
  const mx = (x1 + x2) / 2;
  const my = (y1 + y2) / 2;
  const dx = x2 - x1;
  const dy = y2 - y1;
  const cx = mx - dy * 0.12;
  const cy = my + dx * 0.08;
  return `M ${x1} ${y1} Q ${cx} ${cy} ${x2} ${y2}`;
}

export function PmHubStudioCanvas({
  state,
  nodes,
  selectedNodeId,
  onSelectNode,
  onInspectStage,
}: {
  state: DashboardStateDto;
  nodes: ReadonlyArray<PmCoordinationNodeDto>;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  onInspectStage: (stageId: string, snapshotId?: string) => void;
}) {
  const run = state.run;
  const [isReplaying, setIsReplaying] = useState(false);

  const selectedIndex = useMemo(() => {
    if (nodes.length === 0) {
      return -1;
    }
    if (selectedNodeId) {
      const found = nodes.findIndex((n) => n.nodeId === selectedNodeId);
      if (found >= 0) {
        return found;
      }
    }
    return nodes.length - 1;
  }, [nodes, selectedNodeId]);

  const activeNode = selectedIndex >= 0 ? nodes[selectedIndex] : null;

  useEffect(() => {
    setIsReplaying(false);
  }, [run?.runId, run?.activeBranchId]);

  useEffect(() => {
    if (!isReplaying || nodes.length === 0) {
      return;
    }
    const timer = window.setInterval(() => {
      const nextIdx = selectedIndex + 1;
      if (nextIdx >= nodes.length) {
        setIsReplaying(false);
        return;
      }
      const nextNode = nodes[nextIdx];
      if (nextNode) {
        onSelectNode(nextNode.nodeId);
      }
    }, 2200);
    return () => window.clearInterval(timer);
  }, [isReplaying, nodes, selectedIndex, onSelectNode]);

  const specialistStages = useMemo(() => {
    const order = state.stagePipelineOrder ?? [];
    return order.filter((sid) => sid !== 'STAGE_1_PM');
  }, [state.stagePipelineOrder]);

  const activeSnapshotsByStage = useMemo(() => {
    const map = new Map<string, SnapshotRecordDto>();
    const branchId = run?.activeBranchId;
    for (const snap of run?.snapshots ?? []) {
      if (snap.branchId === branchId && snap.state !== 'SUPERSEDED') {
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

  const conflictStageSet = useMemo(() => {
    return new Set(nodes.filter((n) => Boolean(n.conflictPoint)).map((n) => n.stageId));
  }, [nodes]);

  if (!run) {
    return null;
  }

  const pmPersona = personaFor('PM_AGENT');
  const pmSnap = activeSnapshotsByStage.get('STAGE_1_PM');
  const hasPending = pendingStageSet.size > 0;
  const activeBeat = activeNode ? beatForNode(activeNode) : null;
  const pmApproved = pmSnap?.state === 'APPROVED' || pmSnap?.state === 'AUTO_APPROVED_LOW_RISK';
  const pmPose: DeskPose = poseOnDesk(
    'PM_AGENT',
    activeNode,
    restingPose({
      hasSnap: Boolean(pmSnap),
      pending:
        hasPending && (activeNode?.stageId === 'STAGE_1_PM' || pendingStageSet.has('STAGE_1_PM')),
      approved: Boolean(pmApproved) && !hasPending,
      isPm: true,
    }),
  );

  const activeTargetStageId = activeNode?.stageId ?? null;
  const isFlowFromPmToSpecialist =
    activeNode !== null &&
    activeNode.fromRole === 'PM_AGENT' &&
    activeNode.toRole !== 'PM_AGENT' &&
    activeNode.toRole !== 'HUMAN';
  const isFlowFromSpecialistToPm =
    activeNode !== null &&
    activeNode.toRole === 'PM_AGENT' &&
    activeNode.fromRole !== 'PM_AGENT' &&
    activeNode.fromRole !== 'HUMAN';

  const handleToggleReplay = () => {
    if (nodes.length === 0) {
      return;
    }
    if (!isReplaying) {
      if (selectedIndex >= nodes.length - 1) {
        onSelectNode(nodes[0].nodeId);
      }
      setIsReplaying(true);
    } else {
      setIsReplaying(false);
    }
  };

  return (
    <section className="studio-stage-shell" aria-label="团队协同工作画面">
      <div className="studio-stage-header">
        <div className="studio-stage-title-block">
          <div className="studio-stage-kicker">
            <span className="studio-sun-dot" aria-hidden="true" />
            <span>产品经理统筹协作</span>
            {run.branches.length > 1 ? (
              <span className="studio-branch-pill subtle">已调整 {run.branches.length - 1} 轮</span>
            ) : null}
          </div>
          <h1 className="studio-project-title">{run.title}</h1>
        </div>

        <div className="studio-replay-controls">
          <Button
            size="sm"
            variant={isReplaying ? 'violet' : 'primary'}
            onClick={handleToggleReplay}
          >
            {isReplaying ? '⏸ 暂停回放' : '▶ 回放交流过程'}
          </Button>
          <div className="studio-step-nav">
            <button
              type="button"
              className="studio-icon-btn"
              disabled={selectedIndex <= 0}
              onClick={() => {
                setIsReplaying(false);
                if (selectedIndex > 0) {
                  onSelectNode(nodes[selectedIndex - 1].nodeId);
                }
              }}
              aria-label="上一条交流"
              title="上一条交流"
            >
              ‹
            </button>
            <span className="studio-step-counter">
              {nodes.length > 0 ? `${selectedIndex + 1} / ${nodes.length}` : '0 / 0'}
            </span>
            <button
              type="button"
              className="studio-icon-btn"
              disabled={selectedIndex < 0 || selectedIndex >= nodes.length - 1}
              onClick={() => {
                setIsReplaying(false);
                if (selectedIndex + 1 < nodes.length) {
                  onSelectNode(nodes[selectedIndex + 1].nodeId);
                }
              }}
              aria-label="下一条交流"
              title="下一条交流"
            >
              ›
            </button>
          </div>
        </div>
      </div>

      <OfficeRoom
        className="studio-room-canvas"
        replaying={isReplaying}
        focused={Boolean(activeNode)}
      >
        <svg
          className="studio-connections-svg"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="studioGradDispatch" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#d97706" />
              <stop offset="100%" stopColor="#f59e0b" />
            </linearGradient>
            <linearGradient id="studioGradReturn" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#059669" />
              <stop offset="100%" stopColor="#10b981" />
            </linearGradient>
            <linearGradient id="studioGradFeedback" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#e11d48" />
              <stop offset="100%" stopColor="#f97316" />
            </linearGradient>
          </defs>

          {specialistStages.map((stageId, idx) => {
            const coords =
              SPECIALIST_SLOTS[stageId] ?? FALLBACK_COORDS[idx % FALLBACK_COORDS.length];
            const isActiveEdge = activeTargetStageId === stageId;
            const hasReached = activeSnapshotsByStage.has(stageId);
            const pathOut = buildCurvedPath(HUB_COORDS.x, HUB_COORDS.y, coords.x, coords.y);
            const pathIn = buildCurvedPath(coords.x, coords.y, HUB_COORDS.x, HUB_COORDS.y);

            const isFeedbackKind =
              isActiveEdge &&
              (activeNode?.kind === 'FEEDBACK' ||
                activeNode?.kind === 'RELAY' ||
                activeNode?.kind === 'ESCALATE');

            const strokeColor = isActiveEdge
              ? isFeedbackKind
                ? 'url(#studioGradFeedback)'
                : isFlowFromSpecialistToPm
                  ? 'url(#studioGradReturn)'
                  : 'url(#studioGradDispatch)'
              : hasReached
                ? 'rgba(217, 119, 6, 0.34)'
                : 'rgba(148, 128, 108, 0.22)';

            return (
              <g key={stageId}>
                <path
                  d={pathOut}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isActiveEdge ? 0.72 : hasReached ? 0.42 : 0.3}
                  strokeDasharray={
                    isActiveEdge && isFeedbackKind ? '1.6 1.1' : hasReached ? undefined : '1.2 1.2'
                  }
                  className={isActiveEdge ? 'studio-edge-active' : 'studio-edge-idle'}
                />
                {isActiveEdge &&
                !isFeedbackKind &&
                (isFlowFromPmToSpecialist || isFlowFromSpecialistToPm) ? (
                  <g className="studio-packet-orb">
                    <animateMotion
                      dur={isReplaying ? '0.95s' : '1.7s'}
                      repeatCount="indefinite"
                      path={isFlowFromSpecialistToPm ? pathIn : pathOut}
                    />
                    <rect
                      x="-2.1"
                      y="-1.35"
                      width="4.2"
                      height="2.7"
                      rx="0.25"
                      fill={isFeedbackKind ? '#ffe1e6' : '#fff8ee'}
                      stroke={isFeedbackKind ? '#d4526a' : '#8d5b32'}
                      strokeWidth="0.18"
                    />
                    <path
                      d="M2.1 -1.35 L0.7 -1.35 L2.1 -0.05 Z"
                      fill={isFeedbackKind ? '#fecdd3' : '#f3e0c4'}
                    />
                  </g>
                ) : null}
              </g>
            );
          })}
        </svg>

        <DeskStation
          hub
          spotlight={Boolean(activeNode)}
          waiting={pmPose === 'wait'}
          name={pmPersona.personName}
          role={pmPersona.codename}
          avatarSrc={pmPersona.avatarSrc}
          fallback={pmPersona.propEmoji}
          accent={pmPersona.accentColor}
          craft={pmPersona.craft}
          pose={pmPose}
          beatKey={activeNode?.nodeId ?? 'pm-rest'}
          paper={
            pmSnap && pmPose !== 'work' && pmPose !== 'write' && pmPose !== 'receive'
              ? pmPersona.paperLabel
              : undefined
          }
          style={{ left: `${HUB_COORDS.x}%`, top: `${HUB_COORDS.y}%` }}
          onClick={() => onInspectStage('STAGE_1_PM', pmSnap?.snapshotId)}
          title={`${pmPersona.personName}的工位`}
        />

        {specialistStages.map((stageId, idx) => {
          const coords = SPECIALIST_SLOTS[stageId] ?? FALLBACK_COORDS[idx % FALLBACK_COORDS.length];
          const persona = personaFor(stageId);
          const snap = activeSnapshotsByStage.get(stageId);
          const isPending = pendingStageSet.has(stageId);
          const approved = snap?.state === 'APPROVED' || snap?.state === 'AUTO_APPROVED_LOW_RISK';
          const pose = poseOnDesk(
            persona.role,
            activeNode,
            restingPose({
              hasSnap: Boolean(snap),
              pending: isPending,
              approved: Boolean(approved),
              isPm: false,
            }),
          );
          const showPaper =
            Boolean(snap) &&
            (pose === 'idle' || pose === 'handoff' || pose === 'cheer' || pose === 'wait');
          const hot =
            pose === 'argue' ||
            (isPending && conflictStageSet.has(stageId) && activeTargetStageId === stageId);

          return (
            <DeskStation
              key={stageId}
              spotlight={activeTargetStageId === stageId}
              waiting={isPending}
              name={persona.personName}
              role={persona.codename}
              avatarSrc={persona.avatarSrc}
              fallback={persona.propEmoji}
              accent={persona.accentColor}
              craft={persona.craft}
              pose={pose}
              beatKey={activeNode?.nodeId ?? `${stageId}-rest`}
              paper={showPaper ? persona.paperLabel : undefined}
              paperHot={hot}
              style={{ left: `${coords.x}%`, top: `${coords.y}%` } as CSSProperties}
              onClick={() => onInspectStage(stageId, snap?.snapshotId)}
              title={`${persona.personName}的工位`}
            />
          );
        })}
      </OfficeRoom>

      {activeNode && activeBeat ? (
        <div className="studio-spotlight-strip">
          <TalkBeat
            from={talkFace(activeNode.fromRole)}
            to={activeNode.fromRole === activeNode.toRole ? undefined : talkFace(activeNode.toRole)}
            glyph={activeBeat.glyph}
            motion={activeBeat.motion}
            said={activeBeat.did}
            brought={activeBeat.handed}
            clash={activeBeat.conflict}
          />
          <div className="studio-spotlight-actions">
            <Button
              size="sm"
              variant="outline"
              onClick={() => onInspectStage(activeNode.stageId, activeNode.snapshotId)}
            >
              打开
            </Button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
