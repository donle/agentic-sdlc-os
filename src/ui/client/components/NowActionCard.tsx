/**
 * @file NowActionCard.tsx
 * @description 首页「现在轮到你」主卡片（可视化改版）：
 * - 用大白话 + 动漫头像 + 一张成果缩略图，说清「谁交了卷、你点头会发生什么」；
 * - 有分歧时用两张可视方案卡让人一眼选一边，长篇理由默认折叠；
 * - 拍板按钮旁直接画出接力去向（你 → 赵工 → 刘工），非工程同事也能看懂流程；
 * - 全部做完 / 正在推进 / 无权限三种状态也保持同一套视觉语言。
 */

import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { personaFor } from '../lib/agentPersona.ts';
import { truncate } from '../lib/display.ts';
import { chineseActionButtonLabel, humanizeText } from '../lib/plainLanguage.ts';
import type { PerspectiveState } from '../lib/perspective.ts';
import { plainRiskReasons, readOptionCard, stageDutyShort } from '../lib/studioStory.ts';
import type {
  DashboardStateDto,
  NegotiationTurnDto,
  NotificationDto,
  SnapshotRecordDto,
} from '../types.ts';
import { ArtifactPeek, artifactPlainConclusion } from './ArtifactPeek.tsx';
import { Buddy } from './Buddy.tsx';

const CONFETTI = Array.from({ length: 14 }, (_, index) => index);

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
  const [noteOpen, setNoteOpen] = useState(false);
  const [pickedOption, setPickedOption] = useState<'A' | 'B'>('A');
  const [stampText, setStampText] = useState<string | null>(null);
  const [clashDetailOpen, setClashDetailOpen] = useState(false);

  const run = state.run;
  const activeNotif = notifications[0] ?? null;

  useEffect(() => {
    setPickedOption('A');
    setNote('');
    setNoteOpen(false);
    setClashDetailOpen(false);
  }, [activeNotif?.notificationId]);

  const pipeline = state.stagePipelineOrder ?? [];

  const derived = useMemo(() => {
    if (!run) {
      return null;
    }
    const activeSnapsByStage = new Map<string, SnapshotRecordDto>();
    for (const snap of run.snapshots ?? []) {
      if (snap.branchId === run.activeBranchId && snap.state !== 'SUPERSEDED') {
        activeSnapsByStage.set(snap.stageId, snap);
      }
    }
    let doneCount = 0;
    for (const snap of activeSnapsByStage.values()) {
      if (snap.state === 'APPROVED' || snap.state === 'AUTO_APPROVED_LOW_RISK') {
        doneCount += 1;
      }
    }
    if (run.status === 'COMPLETED') {
      doneCount = pipeline.length;
    }
    if (!activeNotif) {
      const currentStageId = run.currentStageId ?? pipeline[pipeline.length - 1] ?? null;
      return {
        activeSnapsByStage,
        focusSnap: (currentStageId ? activeSnapsByStage.get(currentStageId) : null) ?? null,
        doneCount,
      };
    }
    const focusStageId =
      activeNotif.stageId || run.currentStageId || pipeline[pipeline.length - 1] || 'STAGE_1_PM';
    const focusSnap =
      (!activeNotif.relatedSnapshotId.startsWith('RETRY:')
        ? run.snapshots?.find((s) => s.snapshotId === activeNotif.relatedSnapshotId)
        : undefined) ??
      activeSnapsByStage.get(focusStageId) ??
      null;
    return { activeSnapsByStage, focusSnap, doneCount };
  }, [run, activeNotif, pipeline]);

  if (!run || !derived) {
    return null;
  }

  const focusStageId =
    activeNotif?.stageId ?? run.currentStageId ?? pipeline[pipeline.length - 1] ?? 'STAGE_1_PM';
  const focusIndex = Math.max(0, pipeline.indexOf(focusStageId));
  const nextStageId = focusIndex + 1 < pipeline.length ? pipeline[focusIndex + 1] : null;
  const nextNextStageId = focusIndex + 2 < pipeline.length ? pipeline[focusIndex + 2] : null;
  const focusPersona = personaFor(focusStageId);
  const nextPersona = nextStageId ? personaFor(nextStageId) : null;
  const focusSnap = derived.focusSnap;

  const isCompleted = run.status === 'COMPLETED' && !activeNotif;
  const isConflict = activeNotif?.category === 'CONFLICT_ARBITRATION_REQUIRED';
  const latestTurn = isConflict ? negotiationLogs[negotiationLogs.length - 1] : undefined;
  const hasDualOptions = Boolean(
    latestTurn && latestTurn.optionAProposal.trim() && latestTurn.optionBProposal.trim(),
  );
  const optionModels =
    hasDualOptions && latestTurn
      ? [
          readOptionCard(latestTurn.optionAProposal, 0),
          readOptionCard(latestTurn.optionBProposal, 1),
        ]
      : null;

  const conflictRaw = latestTurn
    ? humanizeText(latestTurn.challengePoint)
    : activeNotif
      ? humanizeText(activeNotif.message)
      : '';
  const conflictFocus = conflictRaw
    ? truncate(conflictRaw.split(/[。！？]/)[0] ?? conflictRaw, 64)
    : '';
  const conflictPlain =
    hasDualOptions && optionModels
      ? `一边${optionModels[0].costLabel || '更省时间'}，一边${optionModels[1].costLabel || '更完整'}。你更看重哪个？`
      : conflictFocus;

  const isRiskGate = activeNotif?.category === 'PENDING_VERIFICATION';
  const riskReasons = focusSnap?.riskReasons ?? [];
  const plainConclusion = focusSnap ? artifactPlainConclusion(focusSnap) : '';
  const riskChips = plainRiskReasons(riskReasons);
  const gateOnlySignoff =
    riskReasons.length > 0 &&
    riskReasons.every((reason) => /强制人工|签核|门禁|人工审核/.test(humanizeText(reason)));

  const canAct =
    activeNotif !== null &&
    (activeNotif.accessEvaluation?.canApproveOrArbitrate ??
      perspective.canApproveStage(activeNotif.stageId));
  const denialReason = activeNotif
    ? (activeNotif.accessEvaluation?.denialReason ??
      perspective.getDenialReason(activeNotif.stageId))
    : null;

  const approveOption = activeNotif
    ? activeNotif.actionOptions.find((option) =>
        hasDualOptions
          ? pickedOption === 'A'
            ? option.actionKey === 'CHOOSE_OPTION_A' || option.verdict === 'ARBITRATE_OPTION_A'
            : option.actionKey === 'CHOOSE_OPTION_B' || option.verdict === 'ARBITRATE_OPTION_B'
          : option.verdict === 'APPROVE',
      )
    : undefined;
  const rejectOption = activeNotif?.actionOptions.find((option) => option.verdict === 'REJECT');
  const fallbackOptions =
    activeNotif && !approveOption && !rejectOption ? activeNotif.actionOptions : [];

  const fireDecision = (verdict: string, label: string) => {
    if (!activeNotif) {
      return;
    }
    setStampText(verdict === 'REJECT' ? '已退回修改' : '✓ 已拍板确认');
    window.setTimeout(() => setStampText(null), 950);
    onSubmitDecision(activeNotif, verdict, label, note);
    setNote('');
  };

  const chainFor = (firstStageId: string | null, secondStageId: string | null) => {
    const chain: Array<{ stageId: string; duty: string; name: string }> = [];
    for (const stageId of [firstStageId, secondStageId]) {
      if (!stageId) {
        continue;
      }
      const persona = personaFor(stageId);
      chain.push({
        stageId,
        duty: stageDutyShort(stageId, persona.paperLabel),
        name: persona.personName,
      });
    }
    return chain;
  };

  if (isCompleted) {
    return (
      <section className="cz-now is-done" aria-label="项目已完成">
        <span className="cz-now-confetti" aria-hidden="true">
          {CONFETTI.map((index) => (
            <i
              key={index}
              style={
                {
                  '--ci': index,
                  left: `${6 + ((index * 17) % 88)}%`,
                  animationDelay: `${(index % 7) * 0.22}s`,
                  background:
                    index % 3 === 0
                      ? 'var(--cz-brand)'
                      : index % 3 === 1
                        ? 'var(--cz-ok)'
                        : 'var(--cz-warn)',
                } as CSSProperties
              }
            />
          ))}
        </span>
        <header className="cz-now-head">
          <div className="cz-now-avatar is-celebrate">
            <Buddy roleOrStage={focusStageId} mood="celebrating" size={88} />
            <span className="cz-now-avatar-badge is-ok">全部完成</span>
          </div>
          <div className="cz-now-copy">
            <span className="cz-now-kicker is-ok">🎉 全部 {pipeline.length} 站都做完啦</span>
            <h2 className="cz-now-title">《{run.title}》已交付</h2>
            <p className="cz-now-line">每位同事的成果都收好了，点下面就能逐份查看。</p>
          </div>
        </header>
        <div className="cz-now-squad" aria-label="全员交付成果">
          {pipeline.map((stageId) => {
            const persona = personaFor(stageId);
            return (
              <button
                key={stageId}
                type="button"
                className="cz-squad-face"
                onClick={() => onInspectStage(stageId)}
                title={`看${persona.personName}交出的成果`}
              >
                <Buddy roleOrStage={stageId} mood="celebrating" size={44} />
                <span>
                  {persona.personName}
                  <i aria-hidden="true">✓</i>
                </span>
              </button>
            );
          })}
        </div>
        <div className="cz-now-commit">
          <div className="cz-now-commit-btns">
            <button type="button" className="cz-btn-go cz-btn-go--lg" onClick={onOpenDeliverables}>
              📂 去看看所有成果
            </button>
            {state.rbacContext?.currentUser.isAdmin ? (
              <button type="button" className="cz-btn-soft" onClick={onOpenNewProposal}>
                ＋ 再做一个项目
              </button>
            ) : null}
          </div>
        </div>
      </section>
    );
  }

  if (!activeNotif) {
    const doneCount = derived.doneCount;
    const progress = Math.round((doneCount / Math.max(1, pipeline.length)) * 100);
    const chain = chainFor(nextStageId, nextNextStageId);
    return (
      <section className="cz-now is-working" aria-label="小队正在推进，现在不需要你操作">
        <header className="cz-now-head">
          <div className="cz-now-avatar">
            <Buddy roleOrStage={focusStageId} mood="working" size={88} />
            <span className="cz-now-avatar-badge is-working">工作中</span>
          </div>
          <div className="cz-now-copy">
            <span className="cz-now-kicker">☕ 正在推进 · 不用你动手</span>
            <h2 className="cz-now-title">
              {focusPersona.personName}正在{focusPersona.doingLine}
            </h2>
            <p className="cz-now-line">做好后会送到这里，你只需等一条「等你点头」。</p>
          </div>
        </header>

        <div className="cz-now-progress">
          <div className="cz-now-progress-label">
            <span>今天的小队进度</span>
            <strong>
              {doneCount} / {pipeline.length} 站
            </strong>
          </div>
          <div className="cz-now-progress-track">
            <span style={{ width: `${progress}%` }} />
          </div>
        </div>

        {chain.length > 0 ? <HandoffStrip label="接下来" chain={chain} /> : null}

        <div className="cz-now-commit">
          <div className="cz-now-commit-btns">
            {focusSnap ? (
              <button
                type="button"
                className="cz-btn-soft"
                onClick={() => onInspectStage(focusStageId, focusSnap.snapshotId)}
              >
                👀 看看{focusPersona.personName}做到哪了
              </button>
            ) : null}
            <button type="button" className="cz-btn-link" onClick={onOpenProcess}>
              先看大家怎么商量的 →
            </button>
          </div>
        </div>
      </section>
    );
  }

  const showClash = Boolean(conflictFocus) && (isConflict || !isRiskGate);
  const challengePersona = latestTurn ? personaFor(latestTurn.challengerRole) : focusPersona;
  const responderPersona = latestTurn
    ? personaFor(latestTurn.responderRole)
    : personaFor('PM_AGENT');
  const nextChain = chainFor(nextStageId, nextNextStageId);
  const chosenLabel = pickedOption === 'A' ? '一' : '二';
  const approveLabel = hasDualOptions
    ? `就按方案${chosenLabel}继续`
    : nextPersona
      ? `没问题，交给${nextPersona.personName}`
      : '确认完成，收工！';

  return (
    <section className="cz-now is-waiting" aria-label="现在轮到你确认">
      {stampText ? (
        <div className="cz-stamp-burst" aria-live="polite">
          <div className="cz-stamp-badge">{stampText}</div>
          <span>正在同步给团队…</span>
        </div>
      ) : null}

      <header className="cz-now-head">
        <div className="cz-now-avatar">
          <Buddy roleOrStage={focusStageId} mood="waiting" size={88} />
          <span className="cz-now-avatar-say">交卷啦～</span>
          <span className="cz-now-avatar-badge">{focusIndex + 1}</span>
        </div>
        <div className="cz-now-copy">
          <span className="cz-now-kicker">
            ✋ 第 {focusIndex + 1} 站 · 轮到你拍板
            <i className="cz-now-kicker-time">约 1 分钟</i>
          </span>
          <h2 className="cz-now-title">
            {focusPersona.personName}交来了「{focusPersona.paperLabel}」
          </h2>
          <p className="cz-now-line">
            {hasDualOptions
              ? '两种做法各有利弊，你选一个就能继续。'
              : nextPersona
                ? `看完没问题，点一下交给${nextPersona.personName}。`
                : '看完没问题，点一下这个项目就完成啦。'}
          </p>
        </div>
      </header>

      {showClash ? (
        <div className={`cz-now-note ${clashDetailOpen ? 'is-open' : ''}`}>
          <div className="cz-now-note-row">
            <span className="cz-now-note-faces" aria-hidden="true">
              <Buddy roleOrStage={challengePersona.role} mood="talking" size={30} />
              <i>VS</i>
              <Buddy roleOrStage={responderPersona.role} mood="alert" size={30} />
            </span>
            <div className="cz-now-note-copy">
              <strong>
                {isConflict
                  ? `${challengePersona.personName}和${responderPersona.personName}想法不太一样`
                  : '有一处想先提醒你'}
              </strong>
              <p>{conflictPlain}</p>
            </div>
            <button
              type="button"
              className="cz-now-note-toggle"
              onClick={() => setClashDetailOpen((open) => !open)}
              aria-expanded={clashDetailOpen}
            >
              {clashDetailOpen ? '收起' : '展开'}
              <span aria-hidden="true">{clashDetailOpen ? '▴' : '▾'}</span>
            </button>
          </div>
          {clashDetailOpen ? <p className="cz-now-note-detail">{conflictRaw}</p> : null}
        </div>
      ) : null}

      {!isConflict && isRiskGate ? (
        <div
          className={`cz-now-risk ${clashDetailOpen ? 'is-open' : ''} ${gateOnlySignoff ? 'is-gate' : ''}`}
        >
          <span className="cz-now-risk-ico" aria-hidden="true">
            {gateOnlySignoff ? '🖊' : '⚠'}
          </span>
          <div className="cz-now-risk-copy">
            <strong>
              {gateOnlySignoff
                ? '这一步按流程需要你签个字，确认后继续'
                : '这一步系统标了高风险，建议先看一眼再放行'}
            </strong>
            <span className="cz-now-risk-chips">
              {riskChips.length > 0 ? (
                riskChips.map((chip) => (
                  <i key={chip} className="cz-now-risk-chip">
                    {chip}
                  </i>
                ))
              ) : (
                <i className="cz-now-risk-chip">确认方案与影响范围</i>
              )}
            </span>
          </div>
          {riskReasons.length > 0 ? (
            <button
              type="button"
              className="cz-now-note-toggle"
              onClick={() => setClashDetailOpen((open) => !open)}
              aria-expanded={clashDetailOpen}
            >
              {clashDetailOpen ? '收起' : '看原因'}
              <span aria-hidden="true">{clashDetailOpen ? '▴' : '▾'}</span>
            </button>
          ) : null}
          {clashDetailOpen && riskReasons.length > 0 ? (
            <ul className="cz-now-risk-list">
              {riskReasons.map((reason) => (
                <li key={reason}>{humanizeText(reason)}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {focusSnap ? (
        <ArtifactPeek
          snap={focusSnap}
          authorName={focusPersona.personName}
          onOpen={() => onInspectStage(focusStageId, focusSnap.snapshotId)}
        />
      ) : null}

      {!hasDualOptions && focusSnap ? (
        <div className="cz-now-verdict">
          <span className="cz-now-verdict-ico" aria-hidden="true">
            ✓
          </span>
          <p>{plainConclusion}</p>
        </div>
      ) : null}

      {hasDualOptions && optionModels ? (
        <div className="cz-choice-wrap">
          <div className="cz-choice-head">
            <strong>你选哪一边？</strong>
            <span>点一下选中，再点下面的按钮确认</span>
          </div>
          <div className="cz-choice" role="radiogroup" aria-label="选一个方案">
            {optionModels.map((model, index) => {
              const letter: 'A' | 'B' = index === 0 ? 'A' : 'B';
              const picked = pickedOption === letter;
              const notes = model.notes.filter(
                (item) => !model.costLabel || !/工期|人日|工作日|协审|评审/.test(item),
              );
              return (
                <button
                  key={letter}
                  type="button"
                  role="radio"
                  aria-checked={picked}
                  className={`cz-choice-card is-${model.tone} ${picked ? 'is-picked' : ''}`}
                  onClick={() => setPickedOption(letter)}
                >
                  <span className="cz-choice-top">
                    <span className="cz-choice-badge">{index + 1}</span>
                    <span className="cz-choice-plan">{model.planLabel}</span>
                    {model.recommender ? (
                      <span className="cz-choice-rec">{model.recommender}推荐</span>
                    ) : null}
                    <span className="cz-choice-radio" aria-hidden="true">
                      {picked ? '✓' : ''}
                    </span>
                  </span>
                  <span className="cz-choice-headline">{model.headline}</span>
                  <span className="cz-choice-tags">
                    {model.costLabel ? (
                      <i
                        className={`cz-choice-cost ${
                          /不加工期|不用加/.test(model.costLabel) ? 'is-good' : 'is-warn'
                        }`}
                      >
                        ⏱ {model.costLabel}
                      </i>
                    ) : null}
                    {notes.map((item) => (
                      <i key={item} className="cz-choice-note">
                        {item}
                      </i>
                    ))}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      <HandoffStrip label="你点头之后" chain={nextChain} />

      <div className="cz-now-commit">
        {noteOpen && canAct ? (
          <input
            type="text"
            className="cz-note-input"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            placeholder="想补充什么？比如：标题再大一点、按钮放右边"
            aria-label="补充说明"
          />
        ) : null}

        {canAct ? (
          <>
            <div className="cz-now-commit-btns">
              {approveOption ? (
                <button
                  type="button"
                  className="cz-btn-go cz-btn-go--lg"
                  onClick={() => {
                    const label = hasDualOptions
                      ? `采纳方案${chosenLabel}并继续`
                      : chineseActionButtonLabel(
                          approveOption.actionKey,
                          approveOption.verdict,
                          approveOption.label,
                        );
                    fireDecision(approveOption.verdict, label);
                  }}
                >
                  <span>✓ {approveLabel}</span>
                  <i className="cz-btn-go-arrow" aria-hidden="true">
                    →
                  </i>
                </button>
              ) : null}

              {rejectOption ? (
                <button
                  type="button"
                  className="cz-btn-back is-quiet"
                  onClick={() => fireDecision(rejectOption.verdict, '退回去让团队重新调整')}
                >
                  ↩ 让{focusPersona.personName}再改改
                </button>
              ) : null}

              {fallbackOptions.map((option) => {
                const label = chineseActionButtonLabel(
                  option.actionKey,
                  option.verdict,
                  option.label,
                );
                return (
                  <button
                    key={option.actionKey}
                    type="button"
                    className={option.verdict === 'REJECT' ? 'cz-btn-back' : 'cz-btn-go'}
                    onClick={() => fireDecision(option.verdict, label)}
                  >
                    {label}
                  </button>
                );
              })}

              <button
                type="button"
                className={`cz-now-note-btn ${noteOpen ? 'is-open' : ''}`}
                onClick={() => setNoteOpen((open) => !open)}
                aria-expanded={noteOpen}
              >
                {noteOpen ? '收起补充' : '＋ 加句话'}
              </button>
            </div>
            <p className="cz-now-commit-hint">
              <span aria-hidden="true">🔒</span> 拍板会留在记录里，之后也能回看
            </p>
          </>
        ) : (
          <div className="cz-now-readonly">
            <span aria-hidden="true">👀</span>
            <div>
              <strong>这一步由别的同事负责拍板</strong>
              <p>
                你现在只能查看。{humanizeText(denialReason) || '可在左下角「我」里换负责人身份。'}
              </p>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

function HandoffStrip({
  label,
  chain,
}: {
  label: string;
  chain: ReadonlyArray<{ stageId: string; duty: string; name: string }>;
}) {
  if (chain.length === 0) {
    return (
      <div className="cz-handoff is-final">
        <span className="cz-handoff-label">{label}</span>
        <div className="cz-handoff-final">
          <span aria-hidden="true">🎉</span>
          全部完成，可以直接去看成果
        </div>
      </div>
    );
  }
  return (
    <div className="cz-handoff">
      <span className="cz-handoff-label">{label}</span>
      <ol className="cz-handoff-steps">
        <li className="cz-handoff-you">
          <Buddy look="human" size={30} mood="idle" title="你" />
          <span>
            你<small>拍板</small>
          </span>
        </li>
        {chain.map((person, index) => (
          <li key={person.stageId} className={index > 0 ? 'is-faded' : ''}>
            <span className="cz-handoff-arrow" aria-hidden="true">
              →
            </span>
            <Buddy roleOrStage={person.stageId} size={30} mood="idle" />
            <span>
              {person.name}
              <small>{person.duty}</small>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
