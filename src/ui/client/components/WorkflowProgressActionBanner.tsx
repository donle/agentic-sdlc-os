/**
 * @file WorkflowProgressActionBanner.tsx
 * @description 「📍 当前工作流进展与待你确认」一体化引导面板：
 * 用一眼看懂的 6 步接力进度条标出当前整个项目进展到哪位成员，
 * 并在下方直接呈现：1）该成员本环节得出的最终结论与草图/文档预览；
 * 2）为什么停在这里（矛盾点）；3）现在需要你做什么决定，以及确认后会交接给谁。
 */

import { useState } from 'react';
import { Button, Inline, PaperLine } from '../../kit/index.ts';
import { personaFor } from '../lib/agentPersona.ts';
import { truncate } from '../lib/display.ts';
import { chineseActionButtonLabel, humanizeText } from '../lib/plainLanguage.ts';
import type { PerspectiveState } from '../lib/perspective.ts';
import type {
  DashboardStateDto,
  NegotiationTurnDto,
  NotificationDto,
  SnapshotRecordDto,
} from '../types.ts';
import { AgentAvatar } from './AgentAvatar.tsx';
import { DeliverablePreviewCard } from './DeliverablePreviewCard.tsx';

export function WorkflowProgressActionBanner({
  state,
  notifications,
  negotiationLogs,
  perspective,
  onSubmitDecision,
  onInspectStage,
}: {
  state: DashboardStateDto;
  notifications: ReadonlyArray<NotificationDto>;
  negotiationLogs: ReadonlyArray<NegotiationTurnDto>;
  perspective: PerspectiveState;
  onSubmitDecision: (
    notif: NotificationDto,
    verdict: string,
    label: string,
    reason: string,
  ) => void;
  onInspectStage: (stageId: string, snapshotId?: string) => void;
}) {
  const [note, setNote] = useState('');
  const run = state.run;
  if (!run) {
    return null;
  }

  const pipeline = state.stagePipelineOrder ?? [];
  const activeSnapsByStage = new Map<string, SnapshotRecordDto>();
  for (const snap of run.snapshots ?? []) {
    if (snap.branchId === run.activeBranchId && snap.state !== 'SUPERSEDED') {
      activeSnapsByStage.set(snap.stageId, snap);
    }
  }

  const activeNotif = notifications[0] ?? null;
  const focusStageId =
    activeNotif?.stageId ?? run.currentStageId ?? pipeline[pipeline.length - 1] ?? 'STAGE_1_PM';
  const focusIndex = Math.max(0, pipeline.indexOf(focusStageId));
  const nextStageId = focusIndex + 1 < pipeline.length ? pipeline[focusIndex + 1] : null;
  const focusPersona = personaFor(focusStageId);
  const nextPersona = nextStageId ? personaFor(nextStageId) : null;
  const focusSnap =
    (activeNotif && !activeNotif.relatedSnapshotId.startsWith('RETRY:')
      ? run.snapshots?.find((s) => s.snapshotId === activeNotif.relatedSnapshotId)
      : undefined) ??
    activeSnapsByStage.get(focusStageId) ??
    null;

  const isCompleted = run.status === 'COMPLETED' && !activeNotif;
  const isConflict = activeNotif?.category === 'CONFLICT_ARBITRATION_REQUIRED';
  const latestTurn = isConflict ? negotiationLogs[negotiationLogs.length - 1] : undefined;

  const canAct =
    activeNotif !== null &&
    (activeNotif.accessEvaluation?.canApproveOrArbitrate ??
      perspective.canApproveStage(activeNotif.stageId));
  const denialReason = activeNotif
    ? (activeNotif.accessEvaluation?.denialReason ??
      perspective.getDenialReason(activeNotif.stageId))
    : null;

  const optionA = latestTurn ? humanizeText(latestTurn.optionAProposal) : null;
  const optionB = latestTurn ? humanizeText(latestTurn.optionBProposal) : null;
  const conflictRaw = latestTurn
    ? humanizeText(latestTurn.challengePoint)
    : activeNotif
      ? humanizeText(activeNotif.message)
      : '';
  const conflictFocus = conflictRaw
    ? truncate(conflictRaw.split(/[。！？]/)[0] ?? conflictRaw, 36)
    : '';

  return (
    <section
      className={`progress-action-panel ${activeNotif ? 'is-awaiting-user' : isCompleted ? 'is-done' : ''}`}
      aria-label="当前工作流进度与待办操作"
    >
      {/* 顶部区域说明：一眼看懂整个流程走到哪位成员了 */}
      <div className="progress-panel-header">
        <div className="progress-panel-title-wrap">
          <span className="progress-panel-eyebrow">
            {activeNotif
              ? `第 ${focusIndex + 1}/${pipeline.length} 步 · 等你看`
              : isCompleted
                ? `${pipeline.length} 步都交完了`
                : `第 ${focusIndex + 1}/${pipeline.length} 步`}
          </span>
          <h2 className="progress-panel-heading">
            {activeNotif
              ? `${focusPersona.personName}交回了${focusPersona.handoffLabel}`
              : isCompleted
                ? '可以点上面任意工位回看'
                : `${focusPersona.personName}正在${focusPersona.doingLine}`}
          </h2>
        </div>

        {nextPersona && activeNotif ? (
          <div className="progress-next-handoff">
            <span>确认后交给</span>
            <strong>{nextPersona.personName}</strong>
          </div>
        ) : null}
      </div>

      {/* 横向 6 步接力进度条 */}
      <div className="workflow-stepper" role="list" aria-label="全流程协作进度">
        {pipeline.map((stageId, idx) => {
          const p = personaFor(stageId);
          const snap = activeSnapsByStage.get(stageId);
          const isCurrent = stageId === focusStageId && !isCompleted;
          const isDone =
            isCompleted ||
            (Boolean(snap) &&
              (snap?.state === 'APPROVED' || snap?.state === 'AUTO_APPROVED_LOW_RISK'));
          const isPausedHere = activeNotif?.stageId === stageId;

          return (
            <button
              key={stageId}
              type="button"
              role="listitem"
              className={`workflow-step-item ${isDone ? 'is-done' : ''} ${isCurrent ? 'is-current' : ''} ${isPausedHere ? 'is-paused' : ''}`}
              onClick={() => onInspectStage(stageId, snap?.snapshotId)}
              title={`点击查看${p.personName}的最终结论与交流记录`}
            >
              <div className="workflow-step-badge">
                {isDone ? '✓' : isPausedHere ? '✋' : idx + 1}
              </div>
              <div className="workflow-step-text">
                <strong>{p.personName}</strong>
                <span>{p.paperLabel}</span>
              </div>
              {isPausedHere ? <span className="workflow-step-tag">等你</span> : null}
            </button>
          );
        })}
      </div>

      {/* 主体：确认前直接展示本环节的最终结论与产出（文本/草图/文档） */}
      {focusSnap ? (
        <div className="progress-deliverable-wrap">
          <div className="progress-step-instruction">
            <strong>
              {focusPersona.personName}
              {focusPersona.didLine}
            </strong>
            <button
              type="button"
              className="progress-detail-link"
              onClick={() => onInspectStage(focusStageId, focusSnap.snapshotId)}
            >
              打开
            </button>
          </div>
          <DeliverablePreviewCard state={state} snap={focusSnap} compact />
        </div>
      ) : null}

      {/* 待你审核确认区 */}
      {activeNotif ? (
        <div className="progress-decision-wrap">
          {conflictFocus ? (
            <div className="studio-conflict-box studio-conflict-box--prominent">
              <span className="studio-conflict-tag">{isConflict ? '矛盾' : '要你看的'}</span>
              <span>{conflictFocus}</span>
            </div>
          ) : null}

          {optionA && optionB ? (
            <div className="studio-gate-options-grid">
              <div className="studio-gate-option-card">
                <div className="studio-gate-option-badge">方案一（省工期 · 稳妥推荐）</div>
                <p>{optionA.replace(/^方案[一A][：:]\s*/, '')}</p>
              </div>
              <div className="studio-gate-option-card">
                <div className="studio-gate-option-badge studio-gate-option-badge--alt">
                  方案二（保留原高配 · 需加人日）
                </div>
                <p>{optionB.replace(/^方案[二B][：:]\s*/, '')}</p>
              </div>
            </div>
          ) : null}

          {canAct ? (
            <div className="studio-gate-actions-row">
              <PaperLine
                value={note}
                onChange={setNote}
                placeholder="补一句也行，不写也能确认"
                ariaLabel="确认说明"
              />
              <Inline wrap>
                {activeNotif.actionOptions.map((opt) => {
                  const cleanLabel = chineseActionButtonLabel(
                    opt.actionKey,
                    opt.verdict,
                    opt.label,
                  );
                  return (
                    <Button
                      key={opt.actionKey}
                      size="sm"
                      variant={
                        opt.verdict === 'REJECT'
                          ? 'danger'
                          : opt.actionKey === 'CHOOSE_OPTION_A' || opt.verdict === 'APPROVE'
                            ? 'success'
                            : 'primary'
                      }
                      onClick={() => {
                        onSubmitDecision(activeNotif, opt.verdict, cleanLabel, note);
                        setNote('');
                      }}
                    >
                      {cleanLabel}
                    </Button>
                  );
                })}
              </Inline>
            </div>
          ) : (
            <div className="studio-gate-readonly">
              当前身份仅支持查看（{humanizeText(denialReason) || '可在右上角更多工具切换负责人身份'}
              ）。
            </div>
          )}
        </div>
      ) : (
        <div className="progress-completed-note">
          <AgentAvatar roleOrStage={focusStageId} size="sm" mood="celebrating" />
          <span>{isCompleted ? '都确认过了。' : '没人在等你，他们还在做。'}</span>
        </div>
      )}
    </section>
  );
}
