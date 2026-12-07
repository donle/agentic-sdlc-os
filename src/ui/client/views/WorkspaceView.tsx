/**
 * @file WorkspaceView.tsx
 * @description 「今天」首页：
 * 1）上方全宽：暖光动漫工作室空间舞台（AnimeStudioStage），看清伙伴们谁在哪里、流向哪里、在聊什么；
 * 2）中间：3 格工作室今日轻概况胶囊（进度 / 轮到谁 / 最近一条动态）；
 * 3）下方双栏：左侧「现在轮到你」情景拍板台 + 右侧「问陈工」对话窗 & 工作室最新 3 条动态。
 */

import { useMemo, useState } from 'react';
import { Stack } from '../../kit/index.ts';
import type { WorkbenchApiClient } from '../WorkbenchApiClient.ts';
import { AnimeStudioStage } from '../components/AnimeStudioStage.tsx';
import { Buddy } from '../components/Buddy.tsx';
import type { DrawerContent } from '../components/DetailDrawer.tsx';
import { NowActionCard } from '../components/NowActionCard.tsx';
import { PmDirectChatPanel } from '../components/PmDirectChatPanel.tsx';
import { personaFor } from '../lib/agentPersona.ts';
import { beatForNode } from '../lib/deskBeat.ts';
import { formatRelativeTime } from '../lib/display.ts';
import type { PerspectiveState } from '../lib/perspective.ts';
import { chineseRoleName } from '../lib/plainLanguage.ts';
import { openStageDrawer } from '../lib/stageDrawer.tsx';
import type { DashboardStateDto, NotificationDto } from '../types.ts';

export function WorkspaceView({
  state,
  apiClient,
  perspective,
  submitDecision,
  postComment,
  openDrawer,
  onApplyState,
  onBanner,
  onOpenProcess,
  onOpenDialogues,
  onOpenDeliverables,
  onOpenNewProposal,
}: {
  state: DashboardStateDto;
  apiClient: WorkbenchApiClient;
  perspective: PerspectiveState;
  submitDecision: (notif: NotificationDto, verdict: string, label: string, reason: string) => void;
  postComment: (stageId: string, content: string) => void;
  openDrawer: (content: DrawerContent | null) => void;
  onApplyState: (next: DashboardStateDto) => void;
  onBanner: (message: string, type: 'error' | 'success') => void;
  onOpenProcess: () => void;
  onOpenDialogues: (stageId?: string) => void;
  onOpenDeliverables: () => void;
  onOpenNewProposal: () => void;
}) {
  const run = state.run;
  const nodes = useMemo(() => state.pmCoordinationNodes ?? [], [state.pmCoordinationNodes]);
  const [sendingChat, setSendingChat] = useState(false);

  const pendingNotifications = useMemo(
    () => (state.notifications ?? []).filter((n) => n.requiresHumanAction && !n.resolved),
    [state.notifications],
  );

  if (!run) {
    return null;
  }

  const pipeline = state.stagePipelineOrder ?? [];
  const activeBranchSnaps = (run.snapshots ?? []).filter(
    (s) => s.branchId === run.activeBranchId && s.state !== 'SUPERSEDED',
  );
  const doneCount =
    run.status === 'COMPLETED'
      ? pipeline.length
      : activeBranchSnaps.filter(
          (s) => s.state === 'APPROVED' || s.state === 'AUTO_APPROVED_LOW_RISK',
        ).length;

  const firstPending = pendingNotifications[0] ?? null;
  const focusPersona = personaFor(firstPending?.stageId ?? run.currentStageId);
  const latestNodes = nodes.slice(-3).reverse();
  const latestNode = latestNodes[0] ?? null;
  const latestBeat = latestNode ? beatForNode(latestNode) : null;

  const inspectStage = (stageId: string, snapshotId?: string) =>
    openStageDrawer(
      { state, perspective, openDrawer, submitDecision, postComment, apiClient },
      stageId,
      snapshotId,
    );

  const handleSendPmChat = async (message: string) => {
    setSendingChat(true);
    try {
      const res = await apiClient.chatWithPm(message, run.runId);
      onApplyState(res.dashboardState);
      if (res.actionTaken === 'DISPATCH_ROLLBACK') {
        onBanner('陈工已转达你的修改意见，对应同事正在重新调整', 'success');
      } else if (res.actionTaken === 'GATE_DECISION') {
        onBanner('陈工已按你的决定确认放行，正在安排下一步', 'success');
      }
    } catch (err) {
      onBanner(err instanceof Error ? err.message : '和陈工沟通时出了点小问题', 'error');
    } finally {
      setSendingChat(false);
    }
  };

  return (
    <Stack gap="normal">
      <AnimeStudioStage
        state={state}
        nodes={nodes}
        onInspectStage={inspectStage}
        onOpenDialogues={onOpenDialogues}
      />

      {/* 工作室今日 3 格轻概况 */}
      <div className="cz-pulse-grid" aria-label="今日工作概况">
        <button type="button" className="cz-pulse-card" onClick={onOpenDeliverables}>
          <span className="cz-pulse-kicker">整体进度</span>
          <strong>
            已走完 {doneCount} / {pipeline.length} 站
          </strong>
          <small>点我查看大家交出的全部文档 →</small>
        </button>

        <button
          type="button"
          className={`cz-pulse-card ${firstPending ? 'is-hot' : ''}`}
          onClick={() => inspectStage(firstPending?.stageId ?? run.currentStageId)}
        >
          <span className="cz-pulse-kicker">{firstPending ? '现在等你点头' : '当前值守'}</span>
          <strong>
            {firstPending
              ? `${focusPersona.personName} · 交来「${focusPersona.paperLabel}」`
              : run.status === 'COMPLETED'
                ? '全部都做完啦'
                : `${focusPersona.personName}正在${focusPersona.doingLine}`}
          </strong>
          <small>点我直接看这一步详情 →</small>
        </button>

        <button type="button" className="cz-pulse-card" onClick={() => onOpenDialogues()}>
          <span className="cz-pulse-kicker">总控与 AI 对话</span>
          <strong>
            {latestNode && latestBeat
              ? `${latestNode.stageId ? personaFor(latestNode.stageId).personName : chineseRoleName(latestNode.fromRole)}：${latestBeat.did}`
              : '查看总控派单与 AI 沟通'}
          </strong>
          <small>共 {nodes.length} 条记录 · 点开对话台 →</small>
        </button>
      </div>

      {/* 下方双栏：左「现在轮到你」拍板 + 右「问陈工」与最新动态 */}
      <div className="cz-home-below">
        <div className="cz-home-left">
          <NowActionCard
            state={state}
            notifications={pendingNotifications}
            negotiationLogs={state.negotiationLogs ?? []}
            perspective={perspective}
            onSubmitDecision={submitDecision}
            onInspectStage={inspectStage}
            onOpenDeliverables={onOpenDeliverables}
            onOpenProcess={onOpenProcess}
            onOpenNewProposal={onOpenNewProposal}
          />
        </div>

        <Stack gap="normal" className="cz-home-right">
          <PmDirectChatPanel
            state={state}
            nodes={nodes}
            sending={sendingChat}
            onSendMessage={handleSendPmChat}
            onInspectStage={inspectStage}
            onSelectNode={() => onOpenProcess()}
          />

          {latestNodes.length > 0 ? (
            <section className="cz-mini-feed" aria-label="工作室最新动态">
              <div className="cz-mini-feed-head">
                <strong>工作室刚刚发生</strong>
                <button type="button" className="cz-btn-link" onClick={onOpenProcess}>
                  全部 {nodes.length} 条 →
                </button>
              </div>
              <div className="cz-mini-feed-list">
                {latestNodes.map((n) => {
                  const beat = beatForNode(n);
                  const nodePersona = n.stageId ? personaFor(n.stageId) : null;
                  const actorName = nodePersona
                    ? nodePersona.personName
                    : chineseRoleName(n.fromRole);
                  return (
                    <button
                      key={n.nodeId}
                      type="button"
                      className="cz-mini-feed-item"
                      onClick={() => inspectStage(n.stageId, n.snapshotId)}
                    >
                      <Buddy roleOrStage={n.stageId || n.fromRole} mood="idle" size={34} />
                      <div className="cz-mini-feed-text">
                        <strong>
                          {actorName}：{beat.did}
                        </strong>
                        <small>
                          {beat.handed ? `交出「${beat.handed}」· ` : ''}
                          {formatRelativeTime(n.timestampIso)}
                        </small>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          ) : null}
        </Stack>
      </div>
    </Stack>
  );
}
