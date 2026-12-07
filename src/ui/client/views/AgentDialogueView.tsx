/**
 * @file AgentDialogueView.tsx
 * @description 「Agent 对话」核心一级工作台（仿 IM 全环节对话历史与产出管理台）：
 * - 左栏：「📣 总控派单全景」+ 每个环节的 Agent 对话室列表；
 * - 中栏：直观的 IM 对话框流，真实展现总控派单、角色 Agent 发给 AI 的 Prompt、AI 回复与推理、
 *   自愈重试、同伴分歧协商、交付产物预览卡与人工拍板记录；底部可直接拍板或让总控重派；
 * - 右栏：当前环节的执行概览、产出物管理入口与历次返工版本。
 */

import { useEffect, useMemo, useState } from 'react';
import { Button, EmptyState, StatusChip } from '../../kit/index.ts';
import { Buddy } from '../components/Buddy.tsx';
import { DeliverablePreviewCard } from '../components/DeliverablePreviewCard.tsx';
import type { DrawerContent } from '../components/DetailDrawer.tsx';
import { personaFor } from '../lib/agentPersona.ts';
import { formatRelativeTime } from '../lib/display.ts';
import type { PerspectiveState } from '../lib/perspective.ts';
import type { WorkbenchApiClient } from '../WorkbenchApiClient.ts';
import {
  chineseActionButtonLabel,
  chineseRoleName,
  chineseStageTitle,
  chineseVerdictLabel,
  humanizeText,
} from '../lib/plainLanguage.ts';
import { openStageDrawer } from '../lib/stageDrawer.tsx';
import type {
  AgentDialogueMessageDto,
  DashboardStateDto,
  NotificationDto,
  SnapshotRecordDto,
  StageDialogueThreadDto,
} from '../types.ts';

type MsgFilter = 'ALL' | 'DISPATCH' | 'AI' | 'DELIVER';

function kindLabel(kind: AgentDialogueMessageDto['kind']): string {
  switch (kind) {
    case 'SUPERVISOR_DISPATCH':
      return '总控派单';
    case 'AGENT_TO_AI':
      return '向 AI 提问';
    case 'AI_TO_AGENT':
      return 'AI 回复';
    case 'CONTRACT_RETRY':
      return '校验重试';
    case 'CACHE_REUSE':
      return '复用老方案';
    case 'PEER_NEGOTIATION':
      return '同伴协商';
    case 'DELIVERABLE_SUBMIT':
      return '提交交付物';
    case 'HUMAN_VERDICT':
      return '人工拍板';
  }
}

function matchesFilter(kind: AgentDialogueMessageDto['kind'], filter: MsgFilter): boolean {
  if (filter === 'ALL') {
    return true;
  }
  if (filter === 'DISPATCH') {
    return kind === 'SUPERVISOR_DISPATCH' || kind === 'HUMAN_VERDICT';
  }
  if (filter === 'AI') {
    return (
      kind === 'AGENT_TO_AI' ||
      kind === 'AI_TO_AGENT' ||
      kind === 'CONTRACT_RETRY' ||
      kind === 'CACHE_REUSE'
    );
  }
  return kind === 'PEER_NEGOTIATION' || kind === 'DELIVERABLE_SUBMIT' || kind === 'HUMAN_VERDICT';
}

function dialogueActorName(role: string): string {
  if (role === 'SUPERVISOR_AGENT' || role === 'SUPERVISOR') {
    return '总控 Agent';
  }
  if (role === 'AI_MODEL') {
    return 'AI 助手';
  }
  if (role === 'CACHE_ENGINE') {
    return '语义缓存';
  }
  return chineseRoleName(role);
}

function formatDialogueCopy(text: string): string {
  return humanizeText(text)
    .replace(/总控\s*成员/g, '总控 Agent')
    .replace(/角色\s*成员/g, '角色 Agent');
}

export function AgentDialogueView({
  state,
  perspective,
  initialStageId,
  onSubmitDecision,
  onPostComment,
  onOpenDrawer,
  onSendRollback,
  apiClient,
}: {
  state: DashboardStateDto;
  perspective: PerspectiveState;
  initialStageId?: string | null;
  onSubmitDecision: (
    notif: NotificationDto,
    verdict: string,
    label: string,
    reason: string,
  ) => void;
  onPostComment: (stageId: string, content: string) => void;
  onOpenDrawer: (content: DrawerContent | null) => void;
  onSendRollback: (targetStageId: string, instruction: string) => void;
  apiClient?: WorkbenchApiClient;
}) {
  const run = state.run;
  const threads = useMemo(() => state.agentDialogueThreads ?? [], [state.agentDialogueThreads]);
  const [selectedChannel, setSelectedChannel] = useState<'ALL_DISPATCH' | string>(
    initialStageId || 'ALL_DISPATCH',
  );
  const [filter, setFilter] = useState<MsgFilter>('ALL');
  const [expandedPayloadIds, setExpandedPayloadIds] = useState<Record<string, boolean>>({});
  const [dispatchInput, setDispatchInput] = useState('');

  useEffect(() => {
    if (initialStageId && threads.some((t) => t.stageId === initialStageId)) {
      setSelectedChannel(initialStageId);
    }
  }, [initialStageId, threads]);

  useEffect(() => {
    setFilter('ALL');
  }, [selectedChannel]);

  const activeSnapsByStage = useMemo(() => {
    const map = new Map<string, SnapshotRecordDto>();
    if (!run) {
      return map;
    }
    for (const s of run.snapshots ?? []) {
      if (s.branchId === run.activeBranchId && s.state !== 'SUPERSEDED') {
        map.set(s.stageId, s);
      }
    }
    return map;
  }, [run]);

  const snapById = useMemo(() => {
    const map = new Map<string, SnapshotRecordDto>();
    for (const s of run?.snapshots ?? []) {
      map.set(s.snapshotId, s);
    }
    return map;
  }, [run]);

  const panoramaMessages = useMemo(() => {
    const all: AgentDialogueMessageDto[] = [];
    const seenNegotiations = new Set<string>();
    for (const t of threads) {
      for (const m of t.messages) {
        if (m.kind === 'PEER_NEGOTIATION') {
          const dedupKey = `${m.senderRole}:${m.receiverRole}:${m.headline}:${m.timestampIso}`;
          if (seenNegotiations.has(dedupKey)) {
            continue;
          }
          seenNegotiations.add(dedupKey);
        }
        if (
          m.kind === 'SUPERVISOR_DISPATCH' ||
          m.kind === 'PEER_NEGOTIATION' ||
          m.kind === 'DELIVERABLE_SUBMIT' ||
          m.kind === 'HUMAN_VERDICT' ||
          m.kind === 'CACHE_REUSE'
        ) {
          all.push(m);
        }
      }
    }
    return all;
  }, [threads]);

  if (!run) {
    return null;
  }

  const isPanorama = selectedChannel === 'ALL_DISPATCH';
  const currentThread: StageDialogueThreadDto | null = isPanorama
    ? null
    : (threads.find((t) => t.stageId === selectedChannel) ?? threads[0] ?? null);

  const rawMessages = isPanorama ? panoramaMessages : (currentThread?.messages ?? []);
  const visibleMessages = rawMessages.filter((m) => matchesFilter(m.kind, filter));

  const focusStageId =
    currentThread?.stageId ?? run.currentStageId ?? threads[0]?.stageId ?? 'STAGE_1_PM';
  const focusPersona = personaFor(focusStageId);
  const focusSnap =
    (currentThread?.snapshotId ? snapById.get(currentThread.snapshotId) : null) ??
    activeSnapsByStage.get(focusStageId) ??
    null;

  const pendingNotif = (state.notifications ?? []).find(
    (n) => n.requiresHumanAction && !n.resolved && (isPanorama ? true : n.stageId === focusStageId),
  );
  const activeLiveEvent = useMemo(() => {
    const events = state.liveInteractionStream ?? [];
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const ev = events[i];
      if (!isPanorama && ev.stageId !== focusStageId) {
        continue;
      }
      if (
        ev.lifecycleState === 'RECOGNIZING_INTENT' ||
        ev.lifecycleState === 'EXECUTING' ||
        ev.lifecycleState === 'RETRYING'
      ) {
        const snapTime = focusSnap?.createdAtIso ? Date.parse(focusSnap.createdAtIso) : 0;
        const evTime = Date.parse(ev.timestampIso);
        if (!focusSnap || evTime >= snapTime) {
          return ev;
        }
      }
      break;
    }
    return null;
  }, [state.liveInteractionStream, isPanorama, focusStageId, focusSnap]);
  const canActOnNotif =
    pendingNotif !== undefined &&
    (pendingNotif.accessEvaluation?.canApproveOrArbitrate ??
      perspective.canApproveStage(pendingNotif.stageId));

  const historySnaps = (run.snapshots ?? []).filter((s) => s.stageId === focusStageId);

  const togglePayload = (id: string) => {
    setExpandedPayloadIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const openStageDetails = (stageId: string, snapshotId?: string) =>
    openStageDrawer(
      {
        state,
        perspective,
        openDrawer: onOpenDrawer,
        submitDecision: onSubmitDecision,
        postComment: onPostComment,
        apiClient,
      },
      stageId,
      snapshotId,
    );

  const handleDispatch = () => {
    const clean = dispatchInput.trim();
    if (!clean) {
      return;
    }
    onSendRollback(isPanorama ? '' : focusStageId, clean);
    setDispatchInput('');
  };

  return (
    <div className="cz-im-shell">
      {/* 左栏：总控派单全景 + 各环节 Agent 对话室 */}
      <aside className="cz-im-channels" aria-label="Agent 对话频道列表">
        <div className="cz-im-channels-head">
          <strong>协作频道</strong>
          <small>《{run.title}》</small>
        </div>

        <button
          type="button"
          className={`cz-im-ch is-panorama ${isPanorama ? 'is-active' : ''}`}
          onClick={() => setSelectedChannel('ALL_DISPATCH')}
        >
          <Buddy roleOrStage="SUPERVISOR_AGENT" mood="talking" size={40} />
          <span className="cz-im-ch-text">
            <strong>📣 总控派单全景</strong>
            <small>总控怎样分派任务与收回成果</small>
          </span>
          <span className="cz-im-ch-count">{panoramaMessages.length}</span>
        </button>

        <div className="cz-im-ch-label">各环节 Agent 对话室</div>
        <div className="cz-im-ch-list">
          {threads.map((thread, idx) => {
            const p = personaFor(thread.stageId);
            const active = !isPanorama && currentThread?.stageId === thread.stageId;
            const statusText =
              thread.status === 'waiting_human'
                ? '等你确认'
                : thread.status === 'completed'
                  ? '已交卷'
                  : thread.status === 'active'
                    ? '已产出'
                    : '待派单';
            return (
              <button
                key={thread.stageId}
                type="button"
                className={`cz-im-ch ${active ? 'is-active' : ''}`}
                onClick={() => setSelectedChannel(thread.stageId)}
              >
                <Buddy
                  roleOrStage={thread.stageId}
                  mood={
                    thread.status === 'waiting_human'
                      ? 'waiting'
                      : thread.status === 'completed'
                        ? 'celebrating'
                        : 'idle'
                  }
                  size={38}
                />
                <span className="cz-im-ch-text">
                  <strong>
                    {idx + 1}. {p.personName} · {chineseStageTitle(thread.stageId)}
                  </strong>
                  <small>
                    {thread.messages.length} 条对话 · {p.paperLabel}
                  </small>
                </span>
                <span
                  className={`cz-gate-pill is-${
                    thread.status === 'waiting_human'
                      ? 'warn'
                      : thread.status === 'completed' || thread.status === 'active'
                        ? 'ok'
                        : 'muted'
                  }`}
                >
                  {statusText}
                </span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* 中栏：仿 IM 对话框主体 */}
      <section className="cz-im-chat" aria-label="Agent 对话记录">
        <header className="cz-im-chat-head">
          <div className="cz-im-chat-title">
            <Buddy
              roleOrStage={isPanorama ? 'SUPERVISOR_AGENT' : focusStageId}
              mood={pendingNotif ? 'waiting' : 'talking'}
              size={44}
            />
            <div>
              <h2>
                {isPanorama
                  ? '总控 Agent 派单与全链路交接群'
                  : `${focusPersona.personName}（${focusPersona.codename}）与 AI 对话记录`}
              </h2>
              <small>
                {isPanorama
                  ? '清楚展示总控怎样给每位同事下发任务、哪里产生分歧、以及最终交回了什么'
                  : `环节：${chineseStageTitle(focusStageId)} · 共 ${rawMessages.length} 条记录`}
              </small>
            </div>
          </div>

          <div className="cz-gate-tab-pills" role="tablist">
            {(
              [
                { id: 'ALL', label: '全部' },
                { id: 'DISPATCH', label: '总控派单' },
                { id: 'AI', label: 'Agent ↔ AI' },
                { id: 'DELIVER', label: '协商与交付' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={filter === tab.id}
                className={filter === tab.id ? 'is-active' : ''}
                onClick={() => setFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </header>

        <div className="cz-im-feed">
          {visibleMessages.length === 0 ? (
            <EmptyState
              compact
              title="这一环节还没有产生对话"
              description="等前面的步骤确认后，总控 Agent 会自动派单给这位同事。"
            />
          ) : (
            visibleMessages.map((msg) => {
              const isAgentSide =
                msg.kind === 'AGENT_TO_AI' ||
                msg.kind === 'CONTRACT_RETRY' ||
                msg.kind === 'CACHE_REUSE';
              const isDispatch = msg.kind === 'SUPERVISOR_DISPATCH';
              const isVerdict = msg.kind === 'HUMAN_VERDICT';
              const isDeliverable = msg.kind === 'DELIVERABLE_SUBMIT';
              const isNeg = msg.kind === 'PEER_NEGOTIATION';
              const snap = msg.snapshotId ? snapById.get(msg.snapshotId) : undefined;
              const isExpanded = Boolean(expandedPayloadIds[msg.messageId]);

              const avatarRole =
                msg.senderRole === 'AI_MODEL'
                  ? msg.receiverRole
                  : msg.senderRole === 'HUMAN'
                    ? 'HUMAN'
                    : msg.senderRole;

              return (
                <div
                  key={`${selectedChannel}-${filter}-${msg.messageId}`}
                  className={`cz-im-row ${isAgentSide ? 'is-right' : 'is-left'} kind-${msg.kind.toLowerCase()}`}
                >
                  <Buddy
                    roleOrStage={avatarRole}
                    mood={
                      msg.kind === 'CONTRACT_RETRY' || isNeg
                        ? 'alert'
                        : isVerdict
                          ? 'celebrating'
                          : 'idle'
                    }
                    size={36}
                  />
                  <article className={`cz-im-bubble kind-${msg.kind.toLowerCase()}`}>
                    <header className="cz-im-bubble-head">
                      <span className="cz-im-kind-tag">{kindLabel(msg.kind)}</span>
                      <strong>
                        {msg.senderRole === 'AI_MODEL'
                          ? `AI 助手${msg.modelUsed ? ` · ${msg.modelUsed}` : ''}`
                          : dialogueActorName(msg.senderRole)}
                        {msg.receiverRole && msg.receiverRole !== 'AI_MODEL'
                          ? ` → ${dialogueActorName(msg.receiverRole)}`
                          : ''}
                      </strong>
                      <span className="cz-im-time">{formatRelativeTime(msg.timestampIso)}</span>
                    </header>

                    <div className="cz-im-headline">{formatDialogueCopy(msg.headline)}</div>

                    <div className="cz-im-body">{formatDialogueCopy(msg.body)}</div>

                    {msg.tokensConsumed ? (
                      <div className="cz-im-meta-row">
                        {msg.usedLiveGateway !== undefined ? (
                          <StatusChip tone={msg.usedLiveGateway ? 'success' : 'neutral'}>
                            {msg.usedLiveGateway ? '实时 AI 模型' : '内置标准推演'}
                          </StatusChip>
                        ) : null}
                        <StatusChip tone="brand">消耗 {msg.tokensConsumed} Tokens</StatusChip>
                      </div>
                    ) : null}

                    {isNeg && (msg.optionA || msg.optionB) ? (
                      <div className="cz-im-neg-box">
                        {msg.optionA ? <div>• {formatDialogueCopy(msg.optionA)}</div> : null}
                        {msg.optionB ? <div>• {formatDialogueCopy(msg.optionB)}</div> : null}
                      </div>
                    ) : null}

                    {msg.rawPayload ? (
                      <div className="cz-im-raw-wrap">
                        <button
                          type="button"
                          className="cz-im-raw-toggle"
                          onClick={() => togglePayload(msg.messageId)}
                        >
                          {isExpanded
                            ? '收起完整对话内容 ▴'
                            : msg.kind === 'AGENT_TO_AI'
                              ? '展开完整发给 AI 的提示词 (Prompt) ▾'
                              : '展开 AI 原始完整回复 ▾'}
                        </button>
                        {isExpanded ? <pre className="cz-im-raw-pre">{msg.rawPayload}</pre> : null}
                      </div>
                    ) : null}

                    {isDeliverable && snap ? (
                      <div className="cz-im-deliver-embed">
                        <DeliverablePreviewCard state={state} snap={snap} compact />
                        <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 8 }}>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => openStageDetails(msg.stageId, snap.snapshotId)}
                          >
                            查看完整交付物细节 →
                          </Button>
                        </div>
                      </div>
                    ) : null}

                    {isDispatch && isPanorama ? (
                      <div style={{ marginTop: 6 }}>
                        <button
                          type="button"
                          className="cz-im-raw-toggle"
                          onClick={() => setSelectedChannel(msg.stageId)}
                        >
                          进入「{chineseStageTitle(msg.stageId)}」看 Agent↔AI 对话细节 →
                        </button>
                      </div>
                    ) : null}
                  </article>
                </div>
              );
            })
          )}
          {activeLiveEvent ? (
            <div className="cz-im-row is-left">
              <Buddy roleOrStage={activeLiveEvent.stageId} mood="thinking" size={36} />
              <article className="cz-im-bubble cz-im-live-bubble">
                <header className="cz-im-bubble-head">
                  <span className="cz-live-dot" aria-hidden="true" />
                  <span className="cz-im-kind-tag">实时执行中</span>
                  <strong>{dialogueActorName(activeLiveEvent.agentRole)}</strong>
                  <span className="cz-im-time">
                    {formatRelativeTime(activeLiveEvent.timestampIso)}
                  </span>
                </header>
                <div className="cz-im-headline">{formatDialogueCopy(activeLiveEvent.headline)}</div>
                <div className="cz-im-body">
                  正在等待模型思考或工具执行完毕并校验产出契约，完成后自动追加进本对话流…
                </div>
              </article>
            </div>
          ) : null}
        </div>

        {/* 底部拍板或重新派单区 */}
        <footer className="cz-im-composer">
          {pendingNotif ? (
            <div className="cz-im-gate-bar">
              <span>
                ✋ <strong>{personaFor(pendingNotif.stageId).personName}</strong> 正在等你的确认
              </span>
              {canActOnNotif ? (
                <div className="cz-btn-row">
                  {pendingNotif.actionOptions.map((opt) => {
                    const label = chineseActionButtonLabel(opt.actionKey, opt.verdict, opt.label);
                    return (
                      <Button
                        key={opt.actionKey}
                        size="sm"
                        variant={opt.verdict === 'REJECT' ? 'danger' : 'success'}
                        onClick={() => onSubmitDecision(pendingNotif, opt.verdict, label, '')}
                      >
                        {label}
                      </Button>
                    );
                  })}
                </div>
              ) : (
                <small style={{ color: 'var(--cz-ink-3)' }}>你当前只读查看这一步</small>
              )}
            </div>
          ) : null}

          <div className="cz-im-dispatch-row">
            <input
              type="text"
              className="cz-note-input"
              value={dispatchInput}
              onChange={(ev) => setDispatchInput(ev.target.value)}
              onKeyDown={(ev) => {
                if (ev.key === 'Enter') {
                  ev.preventDefault();
                  handleDispatch();
                }
              }}
              placeholder={
                isPanorama
                  ? '给总控 Agent 发一条新要求（例如：让设计师林工把弹窗改成侧边抽屉重做）…'
                  : `对「${focusPersona.personName}」这一步不满意？直接写修改意见让总控重派…`
              }
              aria-label="向总控下达重派或调整指令"
            />
            <Button
              size="sm"
              variant="primary"
              disabled={!dispatchInput.trim()}
              onClick={handleDispatch}
            >
              让总控重新派单 →
            </Button>
          </div>
        </footer>
      </section>

      {/* 右栏：环节产出与交付管理 */}
      <aside className="cz-im-inspector" aria-label="本环节产出管理">
        <div className="cz-im-insp-card">
          <div className="cz-im-insp-head">
            <Buddy roleOrStage={focusStageId} mood={focusSnap ? 'celebrating' : 'idle'} size={48} />
            <div>
              <strong>{focusPersona.personName}</strong>
              <small>
                {focusPersona.codename} · {chineseStageTitle(focusStageId)}
              </small>
            </div>
          </div>

          <div className="cz-im-insp-kv">
            <div>
              <span>产出物</span>
              <strong>{focusPersona.paperLabel}</strong>
            </div>
            <div>
              <span>所用模型</span>
              <strong>{focusSnap?.modelUsed ?? '尚未运行'}</strong>
            </div>
            <div>
              <span>消耗算力</span>
              <strong>{focusSnap ? `${focusSnap.tokensConsumed} Tokens` : '—'}</strong>
            </div>
            <div>
              <span>版本数</span>
              <strong>{historySnaps.length} 版</strong>
            </div>
          </div>

          {focusSnap ? (
            <Button
              block
              variant="primary"
              size="sm"
              onClick={() => openStageDetails(focusStageId, focusSnap.snapshotId)}
            >
              打开完整交付文档与细节 →
            </Button>
          ) : null}
        </div>

        <div className="cz-im-insp-card">
          <strong>本环节交付概要</strong>
          {focusSnap ? (
            <>
              <p className="cz-deliver-summary">{humanizeText(focusSnap.artifactSummary)}</p>
              <DeliverablePreviewCard state={state} snap={focusSnap} compact />
            </>
          ) : (
            <p className="cz-deliver-summary">总控尚未派单到这里，前面确认后会自动触发。</p>
          )}
        </div>

        {historySnaps.length > 1 ? (
          <div className="cz-im-insp-card">
            <strong>历史改版留档（{historySnaps.length}）</strong>
            <div className="cz-im-hist-list">
              {historySnaps.map((s, idx) => (
                <button
                  key={s.snapshotId}
                  type="button"
                  className="cz-im-hist-item"
                  onClick={() => openStageDetails(focusStageId, s.snapshotId)}
                >
                  <span>
                    第 {idx + 1} 版 · {chineseVerdictLabel(s.state)}
                  </span>
                  <small>{formatRelativeTime(s.createdAtIso)}</small>
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </aside>
    </div>
  );
}
