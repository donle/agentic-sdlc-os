/**
 * @file WorkspaceView.tsx
 * @description 「今天」首页（可视化改版）：
 * 1）上方全宽：暖光动漫工作室空间舞台，看清伙伴们谁在哪里、流向哪里；
 * 2）紧接着一条「小队接力」：6 个动漫头像把整体流程画成一条看得懂的进度线；
 * 3）下方双栏：左侧「现在轮到你」拍板台（少字、多图、后果可视化），
 *    右侧「问陈工」对话窗与工作室刚刚发生的 3 条动态。
 */

import { useMemo, useState } from 'react';
import { Stack } from '../../kit/index.ts';
import type { WorkbenchApiClient } from '../WorkbenchApiClient.ts';
import { AnimeStudioStage } from '../components/AnimeStudioStage.tsx';
import { Buddy } from '../components/Buddy.tsx';
import type { DrawerContent } from '../components/DetailDrawer.tsx';
import { NowActionCard } from '../components/NowActionCard.tsx';
import { PmDirectChatPanel } from '../components/PmDirectChatPanel.tsx';
import { RelayRail } from '../components/RelayRail.tsx';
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

  const latestNodes = useMemo(() => nodes.slice(-3).reverse(), [nodes]);

  if (!run) {
    return null;
  }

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

      <RelayRail
        state={state}
        onInspectStage={inspectStage}
        onOpenDeliverables={onOpenDeliverables}
        onOpenProcess={onOpenProcess}
      />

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
            <section className="cz-feed" aria-label="工作室最新动态">
              <div className="cz-feed-head">
                <span className="cz-feed-title">
                  <i className="cz-feed-live" aria-hidden="true" />
                  工作室刚发生
                </span>
                <button type="button" className="cz-btn-link" onClick={onOpenProcess}>
                  全部 {nodes.length} 条 →
                </button>
              </div>
              <ol className="cz-feed-list">
                {latestNodes.map((node, index) => {
                  const beat = beatForNode(node);
                  const nodePersona = node.stageId ? personaFor(node.stageId) : null;
                  const actorName = nodePersona
                    ? nodePersona.personName
                    : chineseRoleName(node.fromRole);
                  return (
                    <li key={node.nodeId} className={`cz-feed-item is-${beat.tone}`}>
                      <span className="cz-feed-line" aria-hidden="true">
                        <i className="cz-feed-dot" />
                      </span>
                      <button
                        type="button"
                        className="cz-feed-btn"
                        onClick={() => inspectStage(node.stageId, node.snapshotId)}
                        style={{ animationDelay: `${index * 70}ms` }}
                      >
                        <span className="cz-feed-face">
                          <Buddy
                            roleOrStage={node.stageId || node.fromRole}
                            mood="idle"
                            size={32}
                          />
                        </span>
                        <span className="cz-feed-body">
                          <strong>
                            {actorName}
                            <i aria-hidden="true">{beat.glyph}</i>
                          </strong>
                          <span>
                            {beat.did}
                            {beat.handed ? ` · 交出「${beat.handed}」` : ''}
                          </span>
                        </span>
                        <time>{formatRelativeTime(node.timestampIso)}</time>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </section>
          ) : null}
        </Stack>
      </div>
    </Stack>
  );
}
