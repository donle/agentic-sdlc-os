/**
 * @file DeliverablesView.tsx
 * @description 「成果 › 交付文档」第 2 级视图：
 * 把本项目每一位同事交出的东西（需求文档 / 界面草图 / 技术方案 / 代码成果 / 验收报告 / 复盘图表）
 * 按流水线顺序列成干净的大卡片，非技术用户一眼看懂每个人交了什么，点一下打开完整抽屉。
 */

import { Button, EmptyState, Panel, StatusChip } from '../../kit/index.ts';
import { Buddy } from '../components/Buddy.tsx';
import { DeliverablePreviewCard } from '../components/DeliverablePreviewCard.tsx';
import type { DrawerContent } from '../components/DetailDrawer.tsx';
import { moodFromState, personaFor, type AgentMood } from '../lib/agentPersona.ts';
import type { PerspectiveState } from '../lib/perspective.ts';
import { chineseStageTitle, humanizeText } from '../lib/plainLanguage.ts';
import { openStageDrawer } from '../lib/stageDrawer.tsx';
import type { WorkbenchApiClient } from '../WorkbenchApiClient.ts';
import type { DashboardStateDto, NotificationDto, SnapshotRecordDto } from '../types.ts';

export function DeliverablesView({
  state,
  apiClient,
  perspective,
  submitDecision,
  postComment,
  openDrawer,
}: {
  state: DashboardStateDto;
  apiClient?: WorkbenchApiClient;
  perspective: PerspectiveState;
  submitDecision: (notif: NotificationDto, verdict: string, label: string, reason: string) => void;
  postComment: (stageId: string, content: string) => void;
  openDrawer: (content: DrawerContent | null) => void;
}) {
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

  const pendingStageSet = new Set(
    (state.notifications ?? [])
      .filter((n) => n.requiresHumanAction && !n.resolved)
      .map((n) => n.stageId),
  );

  const inspectStage = (stageId: string, snapshotId?: string) =>
    openStageDrawer(
      { state, perspective, openDrawer, submitDecision, postComment, apiClient },
      stageId,
      snapshotId,
    );

  return (
    <Panel
      title="各位同事交出的成果"
      subtitle={`《${run.title}》共 ${pipeline.length} 个环节，点卡片就能打开完整内容`}
    >
      {pipeline.length === 0 ? (
        <EmptyState title="暂无交付环节" description="开一个新项目后，这里会汇总大家的成果。" />
      ) : (
        <div className="cz-deliver-grid">
          {pipeline.map((stageId, idx) => {
            const persona = personaFor(stageId);
            const snap = activeSnapsByStage.get(stageId) ?? null;
            const isWaiting = pendingStageSet.has(stageId);
            const isApproved =
              snap !== null &&
              (snap.state === 'APPROVED' || snap.state === 'AUTO_APPROVED_LOW_RISK');

            const mood: AgentMood = isWaiting
              ? 'waiting'
              : snap
                ? moodFromState(snap.state)
                : run.currentStageId === stageId
                  ? 'working'
                  : 'idle';

            const statusChip = isWaiting
              ? { label: '等你确认', tone: 'warn' as const }
              : isApproved
                ? { label: '已通过', tone: 'success' as const }
                : snap
                  ? { label: '已交出', tone: 'brand' as const }
                  : { label: '还没轮到', tone: 'neutral' as const };

            return (
              <article className="cz-deliver-card" key={stageId}>
                <div className="cz-deliver-head">
                  <Buddy roleOrStage={stageId} mood={mood} size={52} delay={idx * 0.35} />
                  <div className="cz-deliver-head-text">
                    <strong>
                      第 {idx + 1} 步 · {persona.personName}的{persona.paperLabel}
                    </strong>
                    <small>
                      {persona.codename} · {chineseStageTitle(stageId)}
                    </small>
                  </div>
                  <StatusChip tone={statusChip.tone} dot>
                    {statusChip.label}
                  </StatusChip>
                </div>

                {snap ? (
                  <>
                    <p className="cz-deliver-summary">{humanizeText(snap.artifactSummary)}</p>
                    <DeliverablePreviewCard state={state} snap={snap} compact />
                  </>
                ) : (
                  <p className="cz-deliver-summary">
                    {run.currentStageId === stageId
                      ? `${persona.personName}正在${persona.doingLine}，做好后就会摆在这里。`
                      : `等前面的同事做完并确认后，就会交给${persona.personName}。`}
                  </p>
                )}

                <div style={{ marginTop: 'auto', display: 'flex', justifyContent: 'flex-end' }}>
                  <Button
                    size="sm"
                    variant={isWaiting ? 'primary' : 'outline'}
                    onClick={() => inspectStage(stageId, snap?.snapshotId)}
                  >
                    {isWaiting ? '去确认这一步 →' : snap ? '打开完整成果 →' : '查看这一步 →'}
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </Panel>
  );
}
