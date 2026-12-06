/**
 * @file PmDirectChatPanel.tsx
 * @description 「直接问陈工（产品经理）」全上下文对话栏（纯中文自然表达版）：
 * 陈工掌握团队全部交流记录、矛盾点与待确认事项，用户直接在这里提问或下达调整指令即可。
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, PaperNote, StatusChip } from '../../kit/index.ts';
import { personaFor } from '../lib/agentPersona.ts';
import { formatRelativeTime } from '../lib/display.ts';
import { chineseStageTitle, humanizeText } from '../lib/plainLanguage.ts';
import type { DashboardStateDto, PmCoordinationNodeDto } from '../types.ts';
import { AgentAvatar } from './AgentAvatar.tsx';

export function PmDirectChatPanel({
  state,
  nodes,
  sending,
  onSendMessage,
  onInspectStage,
  onSelectNode,
}: {
  state: DashboardStateDto;
  nodes: ReadonlyArray<PmCoordinationNodeDto>;
  sending: boolean;
  onSendMessage: (message: string) => Promise<void>;
  onInspectStage: (stageId: string, snapshotId?: string) => void;
  onSelectNode: (nodeId: string) => void;
}) {
  const [draft, setDraft] = useState('');
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const run = state.run;
  const messages = state.pmChatHistory ?? [];
  const pendingNotifs = (state.notifications ?? []).filter(
    (n) => n.requiresHumanAction && !n.resolved,
  );
  const hasNegotiation = (state.negotiationLogs ?? []).length > 0;
  const pmPersona = personaFor('PM_AGENT');

  const greetingText = useMemo(() => {
    if (!run) {
      return '你好，我是产品经理陈工。新建一个项目后，我会统筹设计师、架构师、工程师、测试师和数据分析师一起推进。';
    }
    const activeSnaps = (run.snapshots ?? []).filter(
      (s) => s.branchId === run.activeBranchId && s.state !== 'SUPERSEDED',
    );
    if (pendingNotifs.length > 0) {
      const first = pendingNotifs[0];
      const isCurrentConflict = first.category === 'CONFLICT_ARBITRATION_REQUIRED';
      return `嗨，我是陈工！《${run.title}》的 ${nodes.length} 条团队交流我都完整记着。\n目前推进到「${chineseStageTitle(first.stageId)}」环节，${isCurrentConflict ? '团队在方案上存在一处分歧，' : '本环节结论与文档已备好，'}正等你审核确认。想了解来龙去脉，或让我转达调整意见给团队，直接在这告诉我～`;
    }
    if (run.status === 'COMPLETED') {
      return `嗨，我是陈工！《${run.title}》已经完成全部团队交付与验收（共记录 ${nodes.length} 条交流）。随时问我任意细节！`;
    }
    return `嗨，我是陈工！《${run.title}》已完成 ${activeSnaps.length}/${state.stagePipelineOrder.length} 个环节，有任何问题随时问我～`;
  }, [run, pendingNotifs, nodes.length, hasNegotiation, state.stagePipelineOrder.length]);

  const quickPrompts = useMemo(() => {
    const list: string[] = [];
    if (hasNegotiation) {
      list.push('团队产生了什么矛盾点？');
    }
    if (pendingNotifs.length > 0) {
      list.push('最后需要我确认什么？');
    } else {
      list.push('现在整体进展到哪了？');
    }
    list.push('设计师林工做了什么方案？');
    list.push('让设计师把弹窗改成侧边抽屉重新设计');
    return list;
  }, [hasNegotiation, pendingNotifs.length]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages.length, sending, run?.runId]);

  const submit = async (text: string) => {
    const clean = text.trim();
    if (!clean || sending) {
      return;
    }
    setDraft('');
    await onSendMessage(clean);
  };

  return (
    <aside className="pm-chat-panel" aria-label="直接问产品经理陈工">
      <div className="pm-chat-header">
        <div className="pm-chat-identity">
          <AgentAvatar
            roleOrStage="PM_AGENT"
            size="md"
            mood={sending ? 'thinking' : pendingNotifs.length > 0 ? 'waiting' : 'working'}
            showMoodBadge
          />
          <div>
            <div className="pm-chat-name-row">
              <strong>{pmPersona.personName}</strong>
              <span className="pm-chat-role-badge">产品经理 · 项目统筹</span>
            </div>
            <div className="pm-chat-memory-hint">
              记住全部 {nodes.length} 条团队交流与矛盾，随时提问或安排调整
            </div>
          </div>
        </div>
        <StatusChip tone="success" dot>
          随时都在
        </StatusChip>
      </div>

      <div className="pm-chat-messages" ref={scrollRef}>
        <div className="pm-msg-row pm-msg-row--pm">
          <AgentAvatar roleOrStage="PM_AGENT" size="xs" />
          <div className="pm-msg-bubble pm-msg-bubble--pm">
            <div className="pm-msg-meta">
              <strong>陈工（产品经理）</strong>
              <span>全流程记忆已同步</span>
            </div>
            <div className="pm-msg-text">{greetingText}</div>
          </div>
        </div>

        {messages.map((msg) => {
          const isUser = msg.sender === 'USER';
          return (
            <div
              key={msg.messageId}
              className={`pm-msg-row ${isUser ? 'pm-msg-row--user' : 'pm-msg-row--pm'}`}
            >
              {!isUser ? <AgentAvatar roleOrStage="PM_AGENT" size="xs" /> : null}
              <div
                className={`pm-msg-bubble ${isUser ? 'pm-msg-bubble--user' : 'pm-msg-bubble--pm'}`}
              >
                <div className="pm-msg-meta">
                  <strong>{isUser ? msg.actorLabel : '陈工（产品经理）'}</strong>
                  <span>{formatRelativeTime(msg.createdAtIso)}</span>
                </div>
                {msg.actionSummary ? (
                  <div className="pm-msg-action-pill">✓ {humanizeText(msg.actionSummary)}</div>
                ) : null}
                <div className="pm-msg-text">
                  {isUser ? msg.content : humanizeText(msg.content)}
                </div>
                {!isUser && (msg.referencedStageId || msg.referencedNodeIds.length > 0) ? (
                  <div className="pm-msg-refs">
                    {msg.referencedNodeIds[0] ? (
                      <button
                        type="button"
                        className="pm-ref-chip"
                        onClick={() => onSelectNode(msg.referencedNodeIds[0])}
                      >
                        定位对应交流
                      </button>
                    ) : null}
                    {msg.referencedStageId ? (
                      <button
                        type="button"
                        className="pm-ref-chip"
                        onClick={() => onInspectStage(msg.referencedStageId!)}
                      >
                        查看「{chineseStageTitle(msg.referencedStageId)}」详情 →
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            </div>
          );
        })}

        {sending ? (
          <div className="pm-msg-row pm-msg-row--pm">
            <AgentAvatar roleOrStage="PM_AGENT" size="xs" mood="thinking" />
            <div className="pm-msg-bubble pm-msg-bubble--pm pm-msg-typing">
              陈工正在翻笔记
              <span className="cz-typing-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            </div>
          </div>
        ) : null}
      </div>

      <div className="pm-quick-prompts">
        {quickPrompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            className="pm-quick-chip"
            disabled={sending}
            onClick={() => void submit(prompt)}
          >
            {prompt}
          </button>
        ))}
      </div>

      <form
        className="pm-chat-composer"
        onSubmit={(ev) => {
          ev.preventDefault();
          void submit(draft);
        }}
      >
        <PaperNote
          rows={2}
          value={draft}
          onChange={setDraft}
          onKeyDown={(ev) => {
            if (ev.key === 'Enter' && !ev.shiftKey) {
              ev.preventDefault();
              void submit(draft);
            }
          }}
          placeholder="问陈工团队交流细节、矛盾点，或直接说「让设计师改成侧边抽屉重新设计」…"
          disabled={sending}
          ariaLabel="发给陈工"
        />
        <div className="pm-chat-composer-footer">
          <span className="pm-chat-tip">按回车即可发送</span>
          <Button
            type="submit"
            size="sm"
            variant="primary"
            loading={sending}
            disabled={!draft.trim()}
          >
            发给陈工 →
          </Button>
        </div>
      </form>
    </aside>
  );
}
