/**
 * @file GateCenterView.tsx
 * @description 「等我确认」一级视图（严格区块化、低文字噪音版）：
 * - 左侧队列：严格拆成「待你拍板」与「已处理归档（可折叠）」两区，每条严格只展示 2 行关键信息，绝不堆长段文字；
 * - 右侧主栏：默认「① 拍板总览」严格分为 4 个独立区块卡片（① 一句话结论与3格指标、② 分歧方案对比、③ 成果预览、④ 你的决定），
 *   复杂的推理日志和团队留言统一隔离到「② 详细推演与留言」页签。
 */

import { useEffect, useMemo, useState } from 'react';
import { Button, EmptyState, SegmentedControl, Stack, StatusChip } from '../../kit/index.ts';
import { AgentDeliverableReview } from '../components/AgentDeliverableReview.tsx';
import { ArtifactReviewWorkbench } from '../components/ArtifactReviewWorkbench.tsx';
import { Buddy } from '../components/Buddy.tsx';
import { DeliverablePreviewCard } from '../components/DeliverablePreviewCard.tsx';
import type { DrawerContent } from '../components/DetailDrawer.tsx';
import { personaFor } from '../lib/agentPersona.ts';
import { ArtifactDetails } from '../lib/artifactDetails.tsx';
import { stageMeta, truncate } from '../lib/display.ts';
import type { PerspectiveState } from '../lib/perspective.ts';
import { chineseActionButtonLabel, chineseStageTitle, humanizeText } from '../lib/plainLanguage.ts';
import { resolveStageReviewSurfaces } from '../lib/reviewSurfaces.ts';
import type { WorkbenchApiClient } from '../WorkbenchApiClient.ts';
import type { DashboardStateDto, NotificationDto } from '../types.ts';

export function GateCenterView({
  state,
  perspective,
  onSubmitDecision,
  onPostComment,
  onOpenDrawer,
  apiClient,
}: {
  state: DashboardStateDto;
  perspective: PerspectiveState;
  onSubmitDecision: (
    notif: NotificationDto,
    verdict: string,
    label: string,
    reason: string,
  ) => void;
  onPostComment: (stageId: string, content: string) => void;
  onOpenDrawer: (content: DrawerContent) => void;
  onOpenDeliverables?: () => void;
  onOpenProcess?: () => void;
  onOpenNewProposal?: () => void;
  apiClient?: WorkbenchApiClient;
}) {
  const [filterMode, setFilterMode] = useState<'all' | 'mine'>('all');
  const [selectedNotifId, setSelectedNotifId] = useState<string | null>(null);
  const [rightTab, setRightTab] = useState<'summary' | 'detail'>('summary');
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [pickedOption, setPickedOption] = useState<'A' | 'B'>('A');
  const [note, setNote] = useState('');
  const [stampText, setStampText] = useState<string | null>(null);

  const all = state.notifications ?? [];
  const filtered = useMemo(
    () =>
      filterMode === 'mine' ? all.filter((n) => n.accessEvaluation?.canApproveOrArbitrate) : all,
    [all, filterMode],
  );
  const pendingList = useMemo(
    () => filtered.filter((n) => n.requiresHumanAction && !n.resolved),
    [filtered],
  );
  const resolvedList = useMemo(
    () => filtered.filter((n) => !(n.requiresHumanAction && !n.resolved)),
    [filtered],
  );

  useEffect(() => {
    setArchiveOpen(pendingList.length === 0);
  }, [pendingList.length, state.run?.runId]);

  useEffect(() => {
    if (filtered.length === 0) {
      setSelectedNotifId(null);
      return;
    }
    const stillVisible = filtered.some((n) => n.notificationId === selectedNotifId);
    if (!stillVisible) {
      const preferred = pendingList[0] ?? filtered[0];
      setSelectedNotifId(preferred.notificationId);
    }
  }, [filtered, pendingList, selectedNotifId]);

  useEffect(() => {
    setPickedOption('A');
    setNote('');
    setRightTab('summary');
  }, [selectedNotifId]);

  const selectedNotif =
    filtered.find((n) => n.notificationId === selectedNotifId) ??
    pendingList[0] ??
    filtered[0] ??
    null;

  const selectedSnap = selectedNotif
    ? (state.run?.snapshots?.find((s) => s.snapshotId === selectedNotif.relatedSnapshotId) ?? null)
    : null;

  const pipeline = state.stagePipelineOrder ?? [];
  const focusStageId = selectedNotif?.stageId ?? 'STAGE_1_PM';
  const focusIdx = Math.max(0, pipeline.indexOf(focusStageId));
  const nextStageId = focusIdx + 1 < pipeline.length ? pipeline[focusIdx + 1] : null;
  const focusPersona = personaFor(focusStageId);
  const reviewSurfaces = resolveStageReviewSurfaces({
    stageId: focusStageId,
    blueprint: state.run?.blueprintSnapshot,
    agents: state.agentProfiles,
    plugins: state.availablePlugins,
  });
  const reviewDensity = perspective.getStageDensity(focusStageId);
  const nextPersona = nextStageId ? personaFor(nextStageId) : null;

  const isPending = Boolean(
    selectedNotif && selectedNotif.requiresHumanAction && !selectedNotif.resolved,
  );
  const isConflict = selectedNotif?.category === 'CONFLICT_ARBITRATION_REQUIRED';
  const latestTurn = isConflict
    ? (state.negotiationLogs ?? [])[(state.negotiationLogs ?? []).length - 1]
    : undefined;
  const optionA = latestTurn ? humanizeText(latestTurn.optionAProposal) : null;
  const optionB = latestTurn ? humanizeText(latestTurn.optionBProposal) : null;
  const hasDualOptions = Boolean(optionA && optionB);

  const summaryRaw = selectedSnap
    ? humanizeText(selectedSnap.artifactSummary)
    : selectedNotif
      ? humanizeText(selectedNotif.message)
      : '';
  const summaryLine = truncate(summaryRaw || focusPersona.catchphrase, 68);

  const conflictRaw = latestTurn
    ? humanizeText(latestTurn.challengePoint)
    : selectedNotif
      ? humanizeText(selectedNotif.message)
      : '';
  const conflictFocus = conflictRaw
    ? truncate(conflictRaw.split(/[。！？]/)[0] ?? conflictRaw, 54)
    : '';
  const conflictPrefix = conflictFocus.replace(/…|\.\.\.$/g, '').slice(0, 14);
  const showZone2 =
    Boolean(selectedNotif) &&
    (hasDualOptions ||
      (isConflict && Boolean(conflictFocus)) ||
      (Boolean(conflictFocus) && !summaryLine.includes(conflictPrefix)));

  const canAct =
    selectedNotif !== null &&
    isPending &&
    (selectedNotif.accessEvaluation?.canApproveOrArbitrate ??
      perspective.canApproveStage(focusStageId));
  const denialReason = selectedNotif
    ? (selectedNotif.accessEvaluation?.denialReason ?? perspective.getDenialReason(focusStageId))
    : null;

  const fireDecision = (verdict: string, label: string) => {
    if (!selectedNotif) {
      return;
    }
    setStampText(verdict === 'REJECT' ? '已退回修改' : '✓ 已拍板确认');
    window.setTimeout(() => setStampText(null), 900);
    onSubmitDecision(selectedNotif, verdict, label, note);
    setNote('');
  };

  const renderQueueItem = (notif: NotificationDto, urgent: boolean) => {
    const p = personaFor(notif.stageId || notif.senderRole);
    const active = selectedNotif?.notificationId === notif.notificationId;
    const conflict = notif.category === 'CONFLICT_ARBITRATION_REQUIRED';
    return (
      <button
        key={notif.notificationId}
        type="button"
        className={`cz-gate-item ${active ? 'is-active' : ''} ${urgent ? 'is-urgent' : ''}`}
        onClick={() => setSelectedNotifId(notif.notificationId)}
      >
        <Buddy
          roleOrStage={notif.stageId || notif.senderRole}
          mood={urgent ? 'waiting' : 'celebrating'}
          size={38}
        />
        <span className="cz-gate-item-text">
          <strong>
            {p.personName} · {chineseStageTitle(notif.stageId)}
          </strong>
          <small>交回「{p.paperLabel}」</small>
        </span>
        <span className={`cz-gate-pill ${urgent ? (conflict ? 'is-bad' : 'is-warn') : 'is-ok'}`}>
          {urgent ? (conflict ? '有分歧' : '待拍板') : '已确认'}
        </span>
      </button>
    );
  };

  const approveOption = selectedNotif?.actionOptions.find((o) =>
    hasDualOptions
      ? pickedOption === 'A'
        ? o.actionKey === 'CHOOSE_OPTION_A' || o.verdict === 'ARBITRATE_OPTION_A'
        : o.actionKey === 'CHOOSE_OPTION_B' || o.verdict === 'ARBITRATE_OPTION_B'
      : o.verdict === 'APPROVE',
  );
  const rejectOption = selectedNotif?.actionOptions.find((o) => o.verdict === 'REJECT');
  const fallbackOptions = approveOption || rejectOption ? [] : (selectedNotif?.actionOptions ?? []);

  return (
    <div className="cz-gate-shell">
      {/* 左侧严控文字的双分区待办队列 */}
      <aside className="cz-gate-rail" aria-label="确认队列">
        <div className="cz-gate-rail-head">
          <div>
            <h2>确认清单</h2>
            <small>
              {pendingList.length > 0 ? `${pendingList.length} 件等你点头` : '当前没有待办'}
            </small>
          </div>
          <StatusChip tone={pendingList.length > 0 ? 'warn' : 'success'} dot>
            {pendingList.length > 0 ? `${pendingList.length} 待办` : '已清空'}
          </StatusChip>
        </div>

        <SegmentedControl
          value={filterMode}
          onChange={(val) => setFilterMode(val)}
          options={[
            { value: 'all', label: '全部', badge: all.length },
            {
              value: 'mine',
              label: '我负责',
              badge: all.filter((n) => n.accessEvaluation?.canApproveOrArbitrate).length,
            },
          ]}
        />

        {filtered.length === 0 ? (
          <EmptyState
            icon="inbox"
            compact
            title="没有需要确认的事项"
            description="同事们做好后会送到这里。"
          />
        ) : (
          <Stack gap="normal">
            {/* 区块 A：待你拍板 */}
            <section className="cz-gate-group is-pending" aria-label="待你拍板">
              <header className="cz-gate-group-head">
                <strong>待你拍板</strong>
                <span>{pendingList.length}</span>
              </header>
              {pendingList.length === 0 ? (
                <div className="cz-gate-group-empty">暂时没有卡住等你的事项 🎉</div>
              ) : (
                <div className="cz-gate-list">
                  {pendingList.map((n) => renderQueueItem(n, true))}
                </div>
              )}
            </section>

            {/* 区块 B：已确认归档（可折叠） */}
            {resolvedList.length > 0 ? (
              <section className="cz-gate-group" aria-label="已确认归档">
                <button
                  type="button"
                  className="cz-gate-group-toggle"
                  onClick={() => setArchiveOpen((o) => !o)}
                  aria-expanded={archiveOpen}
                >
                  <strong>已处理归档（{resolvedList.length}）</strong>
                  <span>{archiveOpen ? '收起 ▴' : '展开查看 ▾'}</span>
                </button>
                {archiveOpen ? (
                  <div className="cz-gate-list">
                    {resolvedList.map((n) => renderQueueItem(n, false))}
                  </div>
                ) : null}
              </section>
            ) : null}
          </Stack>
        )}
      </aside>

      {/* 右侧严格 4 区块审阅台 */}
      <section className="cz-gate-main" aria-label="审阅详情">
        {selectedNotif ? (
          <>
            <div className="cz-gate-main-bar">
              <div className="cz-gate-main-title">
                <strong>
                  {focusPersona.personName} · {chineseStageTitle(focusStageId)}
                </strong>
                <span>
                  第 {focusIdx + 1} / {Math.max(pipeline.length, 1)} 站
                </span>
              </div>
              <div className="cz-gate-tab-pills" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightTab === 'summary'}
                  className={rightTab === 'summary' ? 'is-active' : ''}
                  onClick={() => setRightTab('summary')}
                >
                  ① 拍板总览
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={rightTab === 'detail'}
                  className={rightTab === 'detail' ? 'is-active' : ''}
                  onClick={() => setRightTab('detail')}
                >
                  ② 详细推演与留言
                </button>
              </div>
            </div>

            {rightTab === 'summary' ? (
              <div className="cz-zones">
                {/* 区块 ①：谁交的 & 一句话结论 + 3 格结构化指标 */}
                <article className="cz-zone">
                  <header className="cz-zone-head">
                    <span className="cz-zone-num">1</span>
                    <h3>谁交的 · 一句话结论</h3>
                    <StatusChip tone={isPending ? 'warn' : 'success'} dot>
                      {isPending ? '等你拍板' : '已确认通过'}
                    </StatusChip>
                  </header>

                  <div className="cz-zone-hero">
                    <Buddy
                      roleOrStage={focusStageId}
                      mood={isPending ? 'waiting' : 'celebrating'}
                      size={68}
                    />
                    <div className="cz-zone-hero-text">
                      <strong>
                        {focusPersona.personName}（{focusPersona.codename}）交回了「
                        {focusPersona.paperLabel}」
                      </strong>
                      <p>{summaryLine}</p>
                    </div>
                  </div>

                  <div className="cz-kpi-strip">
                    <div className="cz-kpi-cell">
                      <span>所在步骤</span>
                      <strong>
                        第 {focusIdx + 1} / {Math.max(pipeline.length, 1)} 站
                      </strong>
                    </div>
                    <div className="cz-kpi-cell">
                      <span>需要你做什么</span>
                      <strong>
                        {isPending ? (isConflict ? '二选一拍板' : '核对后放行') : '已确认归档'}
                      </strong>
                    </div>
                    <div className="cz-kpi-cell">
                      <span>确认后交给</span>
                      <strong>
                        {nextPersona
                          ? `${nextPersona.personName}（${nextPersona.codename}）`
                          : '全部完成交付'}
                      </strong>
                    </div>
                  </div>
                </article>

                {/* 区块 ②：分歧焦点与方案对比（仅需要时显示） */}
                {showZone2 ? (
                  <article className="cz-zone is-alert">
                    <header className="cz-zone-head">
                      <span className="cz-zone-num">2</span>
                      <h3>{hasDualOptions ? '大家有分歧 · 选一边方案' : '重点提醒'}</h3>
                    </header>

                    {conflictFocus ? <p className="cz-zone-clash-line">{conflictFocus}</p> : null}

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
                              {pickedOption === 'A' ? '✓ 已选' : '点我选择'}
                            </span>
                          </div>
                          <p>{truncate(optionA.replace(/^方案[一A][：:]\s*/, ''), 90)}</p>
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
                              {pickedOption === 'B' ? '✓ 已选' : '点我选择'}
                            </span>
                          </div>
                          <p>{truncate(optionB.replace(/^方案[二B][：:]\s*/, ''), 90)}</p>
                        </button>
                      </div>
                    ) : null}
                  </article>
                ) : null}

                {/* 区块 ③：成果预览 */}
                <article className="cz-zone">
                  <header className="cz-zone-head">
                    <span className="cz-zone-num">{showZone2 ? '3' : '2'}</span>
                    <h3>{focusPersona.personName}交出的成果预览</h3>
                    {selectedSnap ? (
                      <button
                        type="button"
                        className="cz-btn-link"
                        onClick={() =>
                          onOpenDrawer({
                            title: `${focusPersona.personName}的完整成果`,
                            subtitle: chineseStageTitle(focusStageId),
                            size: 'lg',
                            body: <ArtifactDetails snap={selectedSnap} />,
                          })
                        }
                      >
                        打开全屏精读 →
                      </button>
                    ) : null}
                  </header>
                  {selectedSnap ? (
                    <DeliverablePreviewCard state={state} snap={selectedSnap} compact />
                  ) : (
                    <div className="cz-zone-muted">本条事件暂无附带独立文档预览。</div>
                  )}
                  {reviewDensity === 'L2' &&
                  apiClient &&
                  state.run &&
                  reviewSurfaces.includes('code_editor') ? (
                    <ArtifactReviewWorkbench
                      apiClient={apiClient}
                      runId={state.run.runId}
                      branchId={selectedSnap?.branchId ?? state.run.activeBranchId}
                      surface="code_editor"
                    />
                  ) : null}
                  {reviewDensity === 'L2' &&
                  apiClient &&
                  state.run &&
                  reviewSurfaces.includes('html_preview') ? (
                    <ArtifactReviewWorkbench
                      apiClient={apiClient}
                      runId={state.run.runId}
                      branchId={selectedSnap?.branchId ?? state.run.activeBranchId}
                      surface="html_preview"
                    />
                  ) : null}
                </article>

                {/* 区块 ④：你的决定 */}
                <article className={`cz-zone ${isPending ? 'is-decision' : 'is-done'}`}>
                  {stampText ? (
                    <div className="cz-stamp-burst" aria-live="polite">
                      <div className="cz-stamp-badge">{stampText}</div>
                      <span>正在同步给团队…</span>
                    </div>
                  ) : null}

                  <header className="cz-zone-head">
                    <span className="cz-zone-num">{showZone2 ? '4' : '3'}</span>
                    <h3>{isPending ? '你的决定' : '处理结果'}</h3>
                  </header>

                  {!isPending ? (
                    <div className="cz-zone-done-row">
                      <span>✓ 这一步已经确认处理完了，记录已永久保存。</span>
                      <Button size="sm" variant="outline" onClick={() => setRightTab('detail')}>
                        查看当时细节 →
                      </Button>
                    </div>
                  ) : canAct ? (
                    <div className="cz-now-actions">
                      <input
                        type="text"
                        className="cz-note-input"
                        value={note}
                        onChange={(ev) => setNote(ev.target.value)}
                        placeholder="写一句补充意见（不写也能直接点头）"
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
                            onClick={() =>
                              fireDecision(rejectOption.verdict, '退回去让团队重新调整')
                            }
                          >
                            退回去重改
                          </button>
                        ) : null}
                        {fallbackOptions.map((opt) => {
                          const label = chineseActionButtonLabel(
                            opt.actionKey,
                            opt.verdict,
                            opt.label,
                          );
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
                      当前身份只能查看，不能拍板（
                      {humanizeText(denialReason) || '可在左下角「我」切换身份'}）。
                    </div>
                  )}
                </article>
              </div>
            ) : (
              <AgentDeliverableReview
                key={selectedNotif.notificationId}
                state={state}
                stageId={selectedNotif.stageId}
                perspective={perspective}
                notification={selectedNotif}
                snapshot={selectedSnap}
                apiClient={apiClient}
                onSubmitDecision={onSubmitDecision}
                onPostComment={onPostComment}
                onOpenFullArtifactDrawer={
                  selectedSnap
                    ? () =>
                        onOpenDrawer({
                          title: '完整交付成果与说明',
                          subtitle: stageMeta(selectedNotif.stageId).name,
                          size: 'lg',
                          body: <ArtifactDetails snap={selectedSnap} />,
                        })
                    : undefined
                }
              />
            )}
          </>
        ) : (
          <EmptyState
            icon="shield"
            title="点一下左边任意一项"
            description="右边就会按 1→2→3→4 区块清清楚楚摆出来。"
          />
        )}
      </section>
    </div>
  );
}
