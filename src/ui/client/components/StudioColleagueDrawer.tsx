/**
 * @file StudioColleagueDrawer.tsx
 * @description 极简自然中文「成员结论文档、交流与决策抽屉」：
 * 1）完整展示该成员最终得出的结论内容（需求文档 / 界面设计草图 / 技术蓝图 / 代码预览 / 验收报告 / 效果图表）；
 * 2）展示交流过程、标红矛盾点以及你当年做过的历史选择详情；
 * 3）若当前正等待你审核，直接在此拍板确认。
 */

import { useState } from 'react';
import { Button, Inline, PaperLine, StatusChip, TalkBeat } from '../../kit/index.ts';
import { moodFromState, personaFor, talkFace } from '../lib/agentPersona.ts';
import { beatForNode } from '../lib/deskBeat.ts';
import { formatRelativeTime } from '../lib/display.ts';
import { chineseActionButtonLabel, humanizeText } from '../lib/plainLanguage.ts';
import type { PerspectiveState } from '../lib/perspective.ts';
import type { DashboardStateDto, NotificationDto } from '../types.ts';
import { AgentAvatar } from './AgentAvatar.tsx';
import { DeliverablePreviewCard } from './DeliverablePreviewCard.tsx';
import { ArtifactReviewWorkbench } from './ArtifactReviewWorkbench.tsx';
import type { WorkbenchApiClient } from '../WorkbenchApiClient.ts';
import { resolveStageReviewSurfaces } from '../lib/reviewSurfaces.ts';

export function StudioColleagueDrawer({
  state,
  stageId,
  snapshotId,
  perspective,
  onSubmitDecision,
  onPostComment,
  onClose,
  apiClient,
}: {
  state: DashboardStateDto;
  stageId: string;
  snapshotId?: string;
  perspective: PerspectiveState;
  onSubmitDecision: (
    notif: NotificationDto,
    verdict: string,
    label: string,
    reason: string,
  ) => void;
  onPostComment: (stageId: string, content: string) => void;
  onClose: () => void;
  apiClient?: WorkbenchApiClient;
}) {
  const [decisionNote, setDecisionNote] = useState('');
  const [commentText, setCommentText] = useState('');

  const run = state.run;
  const persona = personaFor(stageId);
  const snap =
    (snapshotId ? run?.snapshots?.find((s) => s.snapshotId === snapshotId) : undefined) ??
    run?.snapshots?.find(
      (s) => s.branchId === run.activeBranchId && s.stageId === stageId && s.state !== 'SUPERSEDED',
    ) ??
    null;

  const activeNotif = (state.notifications ?? []).find(
    (n) => n.stageId === stageId && n.requiresHumanAction && !n.resolved,
  );
  const relatedNodes = (state.pmCoordinationNodes ?? []).filter((n) => n.stageId === stageId);
  const conflictNodes = relatedNodes.filter((n) => Boolean(n.conflictPoint));
  const stageComments = (state.teamComments ?? []).filter((c) => c.stageId === stageId);

  const canAct =
    activeNotif !== undefined &&
    (activeNotif.accessEvaluation?.canApproveOrArbitrate ?? perspective.canApproveStage(stageId));

  return (
    <div className="colleague-drawer-body">
      {/* 角色暖光名片 */}
      <div
        className="colleague-hero-card"
        style={{ '--desk-accent': persona.accentColor } as React.CSSProperties}
      >
        <AgentAvatar
          roleOrStage={stageId}
          size="lg"
          mood={activeNotif ? 'waiting' : moodFromState(snap?.state)}
          showMoodBadge
        />
        <div className="colleague-hero-info">
          <div className="colleague-hero-name">
            <strong>{persona.personName}</strong>
            <span>{persona.codename}</span>
            <StatusChip tone={activeNotif ? 'warn' : snap ? 'success' : 'neutral'}>
              {activeNotif ? '等待你确认' : snap ? '已产出结论' : '尚未轮到'}
            </StatusChip>
          </div>
          <p className="colleague-hero-quote">
            {snap ? humanizeText(snap.artifactSummary) : persona.catchphrase}
          </p>
        </div>
      </div>

      <article
        className="colleague-output"
        style={{ '--desk-accent': persona.accentColor } as React.CSSProperties}
      >
        <header className="colleague-output-head">
          <span className="colleague-output-mark" aria-hidden="true">
            {persona.propEmoji}
          </span>
          <div>
            <p className="colleague-output-kicker">这是{persona.personName}交回的</p>
            <h3>{persona.paperLabel}</h3>
          </div>
        </header>
        {snap ? (
          <DeliverablePreviewCard state={state} snap={snap} />
        ) : (
          <div className="colleague-empty">
            产品经理陈工尚未把任务交接给{persona.personName}，待前面环节确认后将自动启动。
          </div>
        )}
        {apiClient && run && perspective.getStageDensity(stageId) === 'L2'
          ? resolveStageReviewSurfaces({
              stageId,
              blueprint: run.blueprintSnapshot,
              agents: state.agentProfiles,
              plugins: state.availablePlugins,
            }).map((surface) => (
              <ArtifactReviewWorkbench
                key={surface}
                apiClient={apiClient}
                runId={run.runId}
                branchId={snap?.branchId ?? run.activeBranchId}
                surface={surface}
              />
            ))
          : null}
      </article>

      <aside className="colleague-aside">
        <p className="colleague-aside-kicker">旁边这些可以翻、也可以点</p>

        <section className="colleague-aside-block">
          <h3>
            当时怎么商量的
            <span>
              {relatedNodes.length} 条
              {conflictNodes.length > 0 ? ` · ${conflictNodes.length} 处争执` : ''}
            </span>
          </h3>
          {relatedNodes.length === 0 ? (
            <div className="colleague-empty">暂无交流记录。</div>
          ) : (
            <div className="colleague-exchange-list">
              {relatedNodes.map((node) => {
                const cleanChosen = node.chosenOptionDetail
                  ? humanizeText(node.chosenOptionDetail)
                  : '';
                const cleanAlt = node.alternativeOptionDetail
                  ? humanizeText(node.alternativeOptionDetail)
                  : '';
                const beat = beatForNode(node);
                return (
                  <div
                    key={node.nodeId}
                    className={`colleague-exchange-item ${node.conflictPoint && !cleanChosen ? 'has-conflict' : ''}`}
                  >
                    <div className="colleague-exchange-top">
                      <span>{formatRelativeTime(node.timestampIso)}</span>
                    </div>
                    <TalkBeat
                      compact
                      from={talkFace(node.fromRole)}
                      to={node.fromRole === node.toRole ? undefined : talkFace(node.toRole)}
                      glyph={beat.glyph}
                      motion={beat.motion}
                      said={beat.did}
                      brought={beat.handed}
                      clash={beat.conflict}
                    />

                    {cleanChosen ? (
                      <div className="studio-chosen-record">
                        <div className="studio-chosen-header">
                          <span className="studio-chosen-badge">
                            ✅ {humanizeText(node.chosenOptionTitle ?? '你当时选择的方案')}
                          </span>
                        </div>
                        <div className="studio-chosen-detail">{cleanChosen}</div>
                        {cleanAlt ? (
                          <div className="studio-alt-detail">
                            <span>未采纳的另一方案：</span>
                            {cleanAlt}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {activeNotif ? (
          <section className="colleague-aside-block colleague-act">
            <h3>等你拍板</h3>
            <p className="colleague-approval-msg">{humanizeText(activeNotif.message)}</p>
            {canAct ? (
              <>
                <PaperLine
                  value={decisionNote}
                  onChange={setDecisionNote}
                  placeholder="可选：留下一句你的确认说明或修改要求…"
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
                          onSubmitDecision(activeNotif, opt.verdict, cleanLabel, decisionNote);
                          onClose();
                        }}
                      >
                        {cleanLabel}
                      </Button>
                    );
                  })}
                </Inline>
              </>
            ) : (
              <div className="studio-gate-readonly">
                当前身份仅支持查看；如需拍板确认，可在右上角「更多工具」中切换至管理员或对应负责人视角。
              </div>
            )}
          </section>
        ) : null}

        <section className="colleague-aside-block">
          <h3>
            留一句<span>{stageComments.length}</span>
          </h3>
          {stageComments.length > 0 ? (
            <div className="colleague-comments">
              {stageComments.slice(-4).map((c) => (
                <div key={c.commentId} className="colleague-comment-item">
                  <div className="colleague-comment-head">
                    <strong>{humanizeText(c.authorName)}</strong>
                    <span>{formatRelativeTime(c.createdAtIso)}</span>
                  </div>
                  <p>{humanizeText(c.content)}</p>
                </div>
              ))}
            </div>
          ) : null}
          <div className="colleague-comment-form">
            <PaperLine
              value={commentText}
              onChange={setCommentText}
              ariaLabel="补充留言"
              placeholder={`给${persona.personName}或陈工留一句补充意见…`}
            />
            <Button
              size="sm"
              variant="outline"
              disabled={!commentText.trim()}
              onClick={() => {
                onPostComment(stageId, commentText.trim());
                setCommentText('');
              }}
            >
              发送留言
            </Button>
          </div>
        </section>
      </aside>
    </div>
  );
}
