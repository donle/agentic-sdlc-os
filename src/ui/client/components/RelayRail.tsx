/**
 * @file RelayRail.tsx
 * @description 首页「小队接力」可视化进度条：
 * - 把 6 个环节画成一条看得懂的接力线：谁已经交卷、现在谁在等你、谁还在排队；
 * - 每个头像是真实动漫立绘，点一下就能看这位同事这一步的成果与交流；
 * - 顶部圆环 + 一句话说明今天走到哪，替代原先三块偏文字的概况卡。
 */

import type { CSSProperties } from 'react';
import { useMemo } from 'react';
import { personaFor } from '../lib/agentPersona.ts';
import { relayStateLabel, stageDutyShort, type RelayStopState } from '../lib/studioStory.ts';
import type { DashboardStateDto, SnapshotRecordDto } from '../types.ts';
import { Buddy } from './Buddy.tsx';

const RING_RADIUS = 17;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function RelayRail({
  state,
  onInspectStage,
  onOpenDeliverables,
  onOpenProcess,
}: {
  state: DashboardStateDto;
  onInspectStage: (stageId: string, snapshotId?: string) => void;
  onOpenDeliverables: () => void;
  onOpenProcess: () => void;
}) {
  const run = state.run;
  const pipeline = useMemo(() => state.stagePipelineOrder ?? [], [state.stagePipelineOrder]);

  const view = useMemo(() => {
    if (!run) {
      return null;
    }
    const activeSnaps = new Map<string, SnapshotRecordDto>();
    for (const snap of run.snapshots ?? []) {
      if (snap.branchId === run.activeBranchId && snap.state !== 'SUPERSEDED') {
        activeSnaps.set(snap.stageId, snap);
      }
    }
    const pendingSet = new Set(
      (state.notifications ?? [])
        .filter((n) => n.requiresHumanAction && !n.resolved)
        .map((n) => n.stageId),
    );
    const isCompleted = run.status === 'COMPLETED';
    let doneCount = 0;
    const stops = pipeline.map((stageId, index) => {
      const snap = activeSnaps.get(stageId);
      const done =
        isCompleted ||
        Boolean(snap && (snap.state === 'APPROVED' || snap.state === 'AUTO_APPROVED_LOW_RISK'));
      if (done) {
        doneCount += 1;
      }
      const waiting = !isCompleted && pendingSet.has(stageId);
      const working = !done && !waiting && run.currentStageId === stageId;
      const stopState: RelayStopState = done
        ? 'done'
        : waiting
          ? 'waiting'
          : working
            ? 'working'
            : 'queued';
      return { stageId, index, state: stopState, snap, done, waiting };
    });
    const waitingStop = stops.find((stop) => stop.state === 'waiting') ?? null;
    const workingStop = stops.find((stop) => stop.state === 'working') ?? null;
    const focusStageId =
      waitingStop?.stageId ?? workingStop?.stageId ?? run.currentStageId ?? pipeline[0] ?? null;
    const focusPersona = focusStageId ? personaFor(focusStageId) : null;
    const focusIndex = focusStageId ? pipeline.indexOf(focusStageId) : -1;
    const nextStageId =
      focusIndex >= 0 && focusIndex + 1 < pipeline.length ? pipeline[focusIndex + 1] : null;

    const station = focusIndex >= 0 ? `第 ${focusIndex + 1} 站` : '今天这一站';
    let headline: string;
    if (isCompleted) {
      headline = `${pipeline.length} 站全部走完，成果都整理好了`;
    } else if (waitingStop && focusPersona) {
      headline = `现在停在${station}，等你点头`;
    } else if (workingStop && focusPersona) {
      headline = `现在${station}，${focusPersona.personName}正在${focusPersona.doingLine}`;
    } else {
      headline = '大家正准备开工';
    }

    return {
      stops,
      doneCount,
      waitingStop,
      focusStageId,
      focusPersona,
      nextStageId: nextStageId ? personaFor(nextStageId) : null,
      headline,
      isCompleted,
    };
  }, [run, pipeline, state.notifications]);

  if (!run || !view) {
    return null;
  }

  const total = Math.max(1, pipeline.length);
  const percent = view.isCompleted ? 100 : Math.round((view.doneCount / total) * 100);
  const dash = (percent / 100) * RING_CIRCUMFERENCE;

  return (
    <section className="cz-relay" aria-label="小队接力进度">
      <div className="cz-relay-head">
        <div className="cz-relay-ring" aria-hidden="true">
          <svg viewBox="0 0 44 44">
            <circle className="cz-relay-ring-bg" cx="22" cy="22" r={RING_RADIUS} />
            <circle
              className="cz-relay-ring-fill"
              cx="22"
              cy="22"
              r={RING_RADIUS}
              strokeDasharray={`${dash.toFixed(1)} ${RING_CIRCUMFERENCE.toFixed(1)}`}
            />
          </svg>
          <span className="cz-relay-ring-num">
            {view.doneCount}
            <small>/{pipeline.length}</small>
          </span>
        </div>

        <div className="cz-relay-copy">
          <span className="cz-relay-eyebrow">
            <span className="cz-relay-live" aria-hidden="true" />
            小队接力 · 今天
          </span>
          <h2 className="cz-relay-headline">{view.headline}</h2>
          {view.nextStageId && view.waitingStop ? (
            <p className="cz-relay-next">
              你点头后，接力棒交给 <strong>{view.nextStageId.personName}</strong>
              {' · '}
              {stageDutyShort(view.nextStageId.stageId ?? '', view.nextStageId.paperLabel)}
            </p>
          ) : null}
        </div>

        <div className="cz-relay-actions">
          <button type="button" className="cz-relay-action" onClick={onOpenDeliverables}>
            <span aria-hidden="true">📂</span>
            全部成果
          </button>
          <button type="button" className="cz-relay-action is-quiet" onClick={onOpenProcess}>
            <span aria-hidden="true">💬</span>
            协作回放
          </button>
        </div>
      </div>

      <ol
        className="cz-relay-track"
        style={{ '--cz-relay-total': pipeline.length } as CSSProperties}
      >
        {view.stops.map((stop) => {
          const persona = personaFor(stop.stageId);
          const isLast = stop.index === pipeline.length - 1;
          const mood =
            stop.state === 'waiting'
              ? 'waiting'
              : stop.state === 'working'
                ? 'working'
                : stop.state === 'done'
                  ? 'celebrating'
                  : 'idle';
          return (
            <li key={stop.stageId} className={`cz-relay-stop is-${stop.state}`}>
              {!isLast ? <span className="cz-relay-link" aria-hidden="true" /> : null}
              <button
                type="button"
                className="cz-relay-stop-btn"
                onClick={() => onInspectStage(stop.stageId, stop.snap?.snapshotId)}
                title={`点开看${persona.personName}这一步的成果与交流`}
              >
                <span className="cz-relay-avatar">
                  <Buddy
                    roleOrStage={stop.stageId}
                    mood={mood}
                    size={46}
                    delay={stop.index * 0.2}
                  />
                  <span className="cz-relay-badge">
                    {stop.state === 'done' ? '✓' : stop.index + 1}
                  </span>
                  {stop.state === 'waiting' ? (
                    <span className="cz-relay-wait-wave" aria-hidden="true" />
                  ) : null}
                </span>
                <span className="cz-relay-name">
                  {persona.personName}
                  <small>· {stageDutyShort(stop.stageId, persona.paperLabel)}</small>
                </span>
                <span className={`cz-relay-pill is-${stop.state}`}>
                  {relayStateLabel(stop.state)}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
