/**
 * @file NowActionCard.tsx
 * @description 首页「现在轮到你」主卡片：
 * 把最关键的"当前卡在哪、需要我点什么"放大放到首页正中央：
 * - 有待办：直接展示举手的同事 + 大白话结论 + 分歧双方案可点击选择 + 一键拍板按钮（带盖章庆祝动画）；
 * - 全部做完：团队一起欢呼，一键去看交付成果或再开新项目；
 * - 进行中：温和告诉用户现在不用操心，谁正在忙什么。
 */

import { useEffect, useState } from 'react';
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
import { Buddy } from './Buddy.tsx';
import { DeliverablePreviewCard } from './DeliverablePreviewCard.tsx';

export function NowActionCard({
  state,
  notifications,
  negotiationLogs,
  perspective,
  onSubmitDecision,
  onInspectStage,
  onOpenDeliverables,
  onOpenProcess,
  onOpenNewProposal,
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
  onOpenDeliverables: () => void;
  onOpenProcess: () => void;
  onOpenNewProposal: () => void;
}) {
  const [note, setNote] = useState('');
  const [pickedOption, setPickedOption] = useState<'A' | 'B'>('A');
  const [stampText, setStampText] = useState<string | null>(null);

  const run = state.run;
  const activeNotif = notifications[0] ?? null;

  useEffect(() => {
    setPickedOption('A');
    setNote('');
  }, [activeNotif?.notificationId]);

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
  const optionA = latestTurn ? humanizeText(latestTurn.optionAProposal) : null;
  const optionB = latestTurn ? humanizeText(latestTurn.optionBProposal) : null;
  const hasDualOptions = Boolean(optionA && optionB);

  const conflictRaw = latestTurn
    ? humanizeText(latestTurn.challengePoint)
    : activeNotif
      ? humanizeText(activeNotif.message)
      : '';
  const conflictFocus = conflictRaw
    ? truncate(conflictRaw.split(/[。！？]/)[0] ?? conflictRaw, 56)
    : '';

  const canAct =
    activeNotif !== null &&
    (activeNotif.accessEvaluation?.canApproveOrArbitrate ??
      perspective.canApproveStage(activeNotif.stageId));
  const denialReason = activeNotif
    ? (activeNotif.accessEvaluation?.denialReason ??
      perspective.getDenialReason(activeNotif.stageId))
    : null;

  const fireDecision = (verdict: string, label: string) => {
    if (!activeNotif) {
      return;
    }
    setStampText(verdict === 'REJECT' ? '已退回修改' : '✓ 已拍板确认');
    window.setTimeout(() => setStampText(null), 950);
    onSubmitDecision(activeNotif, verdict, label, note);
    setNote('');
  };

  if (isCompleted) {
    return (
      <section className="cz-now is-done" aria-label="项目已完成">
        <div className="cz-banner-cover cz-banner-cover--celebrate">
          <img src="/assets/studio/celebrate-banner.png" alt="小队庆祝完成项目" />
        </div>
        <div className="cz-now-hero">
          <Buddy roleOrStage={focusStageId} mood="celebrating" size={74} />
          <div className="cz-now-bubble">
            <span className="cz-now-kicker">✓ 全部 {pipeline.length} 步都做完啦</span>
            <h2 className="cz-now-title">《{run.title}》已经全部交付验收</h2>
            <p className="cz-now-sub">
              每位同事交出的文档、界面稿、代码和测试结果都整理好了，随时点开看。
            </p>
          </div>
        </div>
        <div className="cz-btn-row">
          <button type="button" className="cz-btn-go" onClick={onOpenDeliverables}>
            去看看所有成果 →
          </button>
          {state.rbacContext?.currentUser.isAdmin ? (
            <button type="button" className="cz-btn-soft" onClick={onOpenNewProposal}>
              ＋ 再创建项目
            </button>
          ) : null}
        </div>
      </section>
    );
  }

  if (!activeNotif) {
    return (
      <section className="cz-now" aria-label="当前不需要你操作">
        <div className="cz-now-hero">
          <Buddy roleOrStage={focusStageId} mood="working" size={82} />
          <div className="cz-now-bubble">
            <span className="cz-now-kicker">正在推进中 · 不用你动手</span>
            <h2 className="cz-now-title">
              {focusPersona.personName}正在{focusPersona.doingLine}
            </h2>
            <p className="cz-now-sub">
              做好后会自动送来请你确认。想围观进度的话，可以看看大家的协作过程。
            </p>
          </div>
        </div>
        <div className="cz-btn-row">
          {focusSnap ? (
            <button
              type="button"
              className="cz-btn-soft"
              onClick={() => onInspectStage(focusStageId, focusSnap.snapshotId)}
            >
              看看{focusPersona.personName}做到哪了
            </button>
          ) : null}
          <button type="button" className="cz-btn-link" onClick={onOpenProcess}>
            看大家怎么商量的 →
          </button>
        </div>
      </section>
    );
  }

  // 根据选中的方案找到对应的操作项
  const approveOption = activeNotif.actionOptions.find((o) =>
    hasDualOptions
      ? pickedOption === 'A'
        ? o.actionKey === 'CHOOSE_OPTION_A' || o.verdict === 'ARBITRATE_OPTION_A'
        : o.actionKey === 'CHOOSE_OPTION_B' || o.verdict === 'ARBITRATE_OPTION_B'
      : o.verdict === 'APPROVE',
  );
  const rejectOption = activeNotif.actionOptions.find((o) => o.verdict === 'REJECT');
  const fallbackOptions = approveOption || rejectOption ? [] : activeNotif.actionOptions;

  const summaryText = focusSnap ? humanizeText(focusSnap.artifactSummary) : '';
  const conflictPrefix = conflictFocus.replace(/…|\.\.\.$/g, '').slice(0, 16);
  const showClashBox =
    Boolean(conflictFocus) &&
    (isConflict || !conflictPrefix || !summaryText.includes(conflictPrefix));

  return (
    <section className="cz-now is-waiting" aria-label="现在轮到你确认">
      {stampText ? (
        <div className="cz-stamp-burst" aria-live="polite">
          <div className="cz-stamp-badge">{stampText}</div>
          <span>正在同步给团队…</span>
        </div>
      ) : null}

      <div className="cz-now-hero">
        <Buddy roleOrStage={focusStageId} mood="waiting" size={88} />
        <div className="cz-now-bubble">
          <span className="cz-now-kicker">
            第 {focusIndex + 1}/{pipeline.length} 步 · 等你点头
          </span>
          <h2 className="cz-now-title">
            {focusPersona.personName}交来了「{focusPersona.handoffLabel}」，
            {nextPersona ? `等你点头后交给${nextPersona.personName}` : '确认完就大功告成啦'}
          </h2>
          <p className="cz-now-sub">
            {focusSnap ? humanizeText(focusSnap.artifactSummary) : focusPersona.catchphrase}
          </p>
        </div>
      </div>

      {showClashBox ? (
        <div className="cz-now-clash">
          <strong>{isConflict ? '大家有分歧：' : '提醒你看：'}</strong>
          <span>{conflictFocus}</span>
        </div>
      ) : null}

      {hasDualOptions && optionA && optionB ? (
        <div className="cz-options" role="radiogroup" aria-label="选一个方案">
          <button
            type="button"
            role="radio"
            aria-checked={pickedOption === 'A'}
            className={`cz-option ${pickedOption === 'A' ? 'is-picked' : ''}`}
            onClick={() => setPickedOption('A')}
          >
            <div className="cz-option-top">
              <span className="cz-option-tag">方案一 · 推荐省时间</span>
              <span className="cz-option-check">
                {pickedOption === 'A' ? '✓ 已选这个' : '点我选择'}
              </span>
            </div>
            <p>{optionA.replace(/^方案[一A][：:]\s*/, '')}</p>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={pickedOption === 'B'}
            className={`cz-option ${pickedOption === 'B' ? 'is-picked' : ''}`}
            onClick={() => setPickedOption('B')}
          >
            <div className="cz-option-top">
              <span className="cz-option-tag is-alt">方案二 · 高配更完整</span>
              <span className="cz-option-check">
                {pickedOption === 'B' ? '✓ 已选这个' : '点我选择'}
              </span>
            </div>
            <p>{optionB.replace(/^方案[二B][：:]\s*/, '')}</p>
          </button>
        </div>
      ) : null}

      {focusSnap ? (
        <div className="cz-now-preview">
          <div className="cz-now-preview-head">
            <span>{focusPersona.personName}交回的成果预览</span>
            <button
              type="button"
              className="cz-btn-link"
              onClick={() => onInspectStage(focusStageId, focusSnap.snapshotId)}
            >
              看完整版 →
            </button>
          </div>
          <DeliverablePreviewCard state={state} snap={focusSnap} compact />
        </div>
      ) : null}

      {canAct ? (
        <div className="cz-now-actions">
          <input
            type="text"
            className="cz-note-input"
            value={note}
            onChange={(ev) => setNote(ev.target.value)}
            placeholder="有补充要求写这里，不写也能直接点确认"
            aria-label="补充说明"
          />
          <div className="cz-btn-row">
            {approveOption ? (
              <button
                type="button"
                className="cz-btn-go"
                onClick={() => {
                  const label = hasDualOptions
                    ? pickedOption === 'A'
                      ? '采纳方案一并继续'
                      : '采纳方案二并继续'
                    : chineseActionButtonLabel(
                        approveOption.actionKey,
                        approveOption.verdict,
                        approveOption.label,
                      );
                  fireDecision(approveOption.verdict, label);
                }}
              >
                {hasDualOptions
                  ? `✓ 就按方案${pickedOption === 'A' ? '一' : '二'}继续`
                  : nextPersona
                    ? `✓ 确认通过，交给${nextPersona.personName}`
                    : '✓ 确认通过，完成项目'}
              </button>
            ) : null}

            {rejectOption ? (
              <button
                type="button"
                className="cz-btn-back"
                onClick={() => fireDecision(rejectOption.verdict, '退回去让团队重新调整')}
              >
                退回去重改
              </button>
            ) : null}

            {fallbackOptions.map((opt) => {
              const label = chineseActionButtonLabel(opt.actionKey, opt.verdict, opt.label);
              return (
                <button
                  key={opt.actionKey}
                  type="button"
                  className={opt.verdict === 'REJECT' ? 'cz-btn-back' : 'cz-btn-go'}
                  onClick={() => fireDecision(opt.verdict, label)}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="studio-gate-readonly">
          你现在的身份只能查看，不能拍板（
          {humanizeText(denialReason) || '可在左下角「我」里换负责人身份'}）。
        </div>
      )}
    </section>
  );
}
