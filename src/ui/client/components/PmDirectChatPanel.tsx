/**
 * @file PmDirectChatPanel.tsx
 * @description 「直接问陈工（产品经理）」对话栏（紧凑可视化版）：
 * - 头像更大、状态更清楚，开场白缩成两句大白话；
 * - 常用问题变成带表情的快捷按钮，点一下就能问；
 * - 输入框只留一行高度，整体不再像一面文字墙。
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, PaperNote, StatusChip } from '../../kit/index.ts';
import { personaFor } from '../lib/agentPersona.ts';
import { formatRelativeTime } from '../lib/display.ts';
import { chineseStageTitle, humanizeText } from '../lib/plainLanguage.ts';
import type { DashboardStateDto, PmCoordinationNodeDto } from '../types.ts';
import { AgentAvatar } from './AgentAvatar.tsx';

interface QuickPrompt {
  readonly icon: string;
  readonly label: string;
  readonly prompt: string;
}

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
      return '你好，我是陈工。开一个项目，我会把大家召集起来一起推进。';
    }
    if (pendingNotifs.length > 0) {
      const first = pendingNotifs[0];
      const isConflict = first.category === 'CONFLICT_ARBITRATION_REQUIRED';
      return isConflict
        ? `我是陈工。现在卡在「${chineseStageTitle(first.stageId)}」，${personaFor(first.stageId).personName}和产品同事有点不同意见，你拍个板就好～`
        : `我是陈工。这一站的成果已经备好，等你点个头就能继续往下走～`;
    }
    if (run.status === 'COMPLETED') {
      return '我是陈工。这次全部交付完成啦，想看哪一份成果、想问什么细节，直接告诉我～';
    }
    const currentPersona = personaFor(run.currentStageId);
    return `我是陈工。${currentPersona.personName}正在${currentPersona.doingLine}，做好就送到你这里。`;
  }, [run, pendingNotifs]);

  const quickPrompts = useMemo<ReadonlyArray<QuickPrompt>>(() => {
    const list: QuickPrompt[] = [];
    if (hasNegotiation) {
      list.push({ icon: '💬', label: '有啥分歧？', prompt: '团队现在有什么分歧点？' });
    }
    if (pendingNotifs.length > 0) {
      list.push({ icon: '✅', label: '要我干啥？', prompt: '最后需要我确认什么？' });
    } else {
      list.push({ icon: '📍', label: '到哪一步了？', prompt: '现在整体进展到哪了？' });
    }
    list.push({ icon: '🎨', label: '林工做了啥？', prompt: '设计师林工做了什么方案？' });
    list.push({ icon: '🛠', label: '让林工改一版', prompt: '让设计师改一版方案' });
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
            showSpeakingWaves={sending}
          />
          <div className="pm-chat-id-text">
            <div className="pm-chat-name-row">
              <strong>{pmPersona.personName}</strong>
              <span className="pm-chat-role-badge">产品经理</span>
            </div>
            <div className="pm-chat-memory-hint">
              <span className="pm-chat-brain" aria-hidden="true">
                🧠
              </span>
              记得 {nodes.length} 条团队交流
            </div>
          </div>
        </div>
        <StatusChip tone="success" dot>
          在线
        </StatusChip>
      </div>

      <div className="pm-chat-messages" ref={scrollRef}>
        <div className="pm-msg-row pm-msg-row--pm">
          <div className="pm-msg-bubble pm-msg-bubble--pm">
            <div className="pm-msg-meta">
              <strong>陈工</strong>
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
                  <strong>{isUser ? msg.actorLabel : '陈工'}</strong>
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
                        定位这条交流
                      </button>
                    ) : null}
                    {msg.referencedStageId ? (
                      <button
                        type="button"
                        className="pm-ref-chip"
                        onClick={() => onInspectStage(msg.referencedStageId!)}
                      >
                        看「{chineseStageTitle(msg.referencedStageId)}」 →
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
        {quickPrompts.map((item) => (
          <button
            key={item.label}
            type="button"
            className="pm-quick-chip"
            disabled={sending}
            onClick={() => void submit(item.prompt)}
          >
            <span aria-hidden="true">{item.icon}</span>
            {item.label}
          </button>
        ))}
      </div>

      <form
        className="pm-chat-composer"
        onSubmit={(event) => {
          event.preventDefault();
          void submit(draft);
        }}
      >
        <PaperNote
          rows={1}
          value={draft}
          onChange={setDraft}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              void submit(draft);
            }
          }}
          placeholder="问陈工细节，或直接说「让林工改成侧边抽屉」…"
          disabled={sending}
          ariaLabel="发给陈工"
        />
        <div className="pm-chat-composer-footer">
          <span className="pm-chat-tip">回车发送</span>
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
