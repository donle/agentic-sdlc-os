/**
 * @file PmCoordinationFeed.tsx
 * @description 团队交流与矛盾记录时间流（纯中文、零工程术语版）：
 * 聚焦展示：1）成员之间交流了什么；2）产生了什么矛盾并高亮标出矛盾点；3）哪些事项需要你审核确认。
 */

import { useMemo, useState } from 'react';
import { Button, TalkBeat } from '../../kit/index.ts';
import { talkFace } from '../lib/agentPersona.ts';
import { beatForNode } from '../lib/deskBeat.ts';
import { formatRelativeTime } from '../lib/display.ts';
import type { PerspectiveState } from '../lib/perspective.ts';
import type { DashboardStateDto, NotificationDto, PmCoordinationNodeDto } from '../types.ts';
import { StudioColleagueDrawer } from './StudioColleagueDrawer.tsx';

type FeedFilter = 'ALL' | 'HANDOFF' | 'CONFLICT' | 'DECISION';

function nodeVisualMeta(kind: PmCoordinationNodeDto['kind']): {
  readonly label: string;
  readonly icon: string;
  readonly tone: 'brand' | 'success' | 'warn' | 'danger' | 'violet';
  readonly group: FeedFilter;
} {
  switch (kind) {
    case 'PROPOSAL_INTAKE':
      return { label: '项目启动', icon: '🌱', tone: 'brand', group: 'HANDOFF' };
    case 'DISPATCH':
      return { label: '交接任务', icon: '📨', tone: 'brand', group: 'HANDOFF' };
    case 'RETURN':
      return { label: '提交方案', icon: '📦', tone: 'violet', group: 'HANDOFF' };
    case 'REVIEW_PASS':
      return { label: '复核通过', icon: '✅', tone: 'success', group: 'HANDOFF' };
    case 'FEEDBACK':
      return { label: '产生矛盾', icon: '⚡', tone: 'danger', group: 'CONFLICT' };
    case 'RELAY':
      return { label: '沟通协调', icon: '💬', tone: 'warn', group: 'CONFLICT' };
    case 'ESCALATE':
      return { label: '待你审核确认', icon: '✋', tone: 'warn', group: 'DECISION' };
    case 'HUMAN_DECISION':
      return { label: '你已确认', icon: '🎯', tone: 'success', group: 'DECISION' };
  }
}

export function PmCoordinationFeed({
  nodes,
  state,
  perspective,
  selectedNodeId,
  onSelectNode,
  onSubmitDecision,
  onPostComment,
}: {
  nodes: ReadonlyArray<PmCoordinationNodeDto>;
  state: DashboardStateDto;
  perspective: PerspectiveState;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  onSubmitDecision: (
    notif: NotificationDto,
    verdict: string,
    label: string,
    reason: string,
  ) => void;
  onPostComment: (stageId: string, content: string) => void;
}) {
  const [filter, setFilter] = useState<FeedFilter>('ALL');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const filteredNodes = useMemo(() => {
    if (filter === 'ALL') {
      return nodes;
    }
    return nodes.filter((n) => nodeVisualMeta(n.kind).group === filter);
  }, [nodes, filter]);

  const counts = useMemo(() => {
    let handoff = 0;
    let conflict = 0;
    let decision = 0;
    for (const n of nodes) {
      const g = nodeVisualMeta(n.kind).group;
      if (g === 'HANDOFF') handoff += 1;
      if (g === 'CONFLICT') conflict += 1;
      if (g === 'DECISION') decision += 1;
    }
    return { handoff, conflict, decision };
  }, [nodes]);

  return (
    <section className="studio-feed-panel" aria-label="成员交流与矛盾记录">
      <div className="studio-feed-header">
        <div>
          <h2 className="studio-feed-title">做过什么，交回了什么</h2>
        </div>

        <div className="studio-filter-pills" role="tablist" aria-label="筛选交流记录">
          {(
            [
              { id: 'ALL', label: `全部 ${nodes.length}` },
              { id: 'HANDOFF', label: `交接 ${counts.handoff}` },
              { id: 'CONFLICT', label: `矛盾 ${counts.conflict}` },
              { id: 'DECISION', label: `等你 ${counts.decision}` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              className={`studio-filter-pill ${filter === tab.id ? 'is-active' : ''}`}
              onClick={() => setFilter(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {filteredNodes.length === 0 ? (
        <div className="studio-feed-empty">当前分类下暂时没有交流记录。</div>
      ) : (
        <div className={`studio-node-timeline ${expandedId ? 'is-open' : ''}`}>
          {filteredNodes.map((node) => {
            const beat = beatForNode(node);
            const from = talkFace(node.fromRole);
            const to = node.fromRole === node.toRole ? undefined : talkFace(node.toRole);
            const isSelected = node.nodeId === selectedNodeId;
            const isOpen = node.nodeId === expandedId;

            return (
              <article
                key={node.nodeId}
                className={`studio-node-card ${isSelected ? 'is-selected' : ''} ${isOpen ? 'is-open' : ''} studio-node-card--${node.status}`}
                style={{ borderLeftColor: from.accent }}
                onClick={() => onSelectNode(node.nodeId)}
              >
                <span className="studio-node-seq">{node.sequence}</span>
                <TalkBeat
                  compact
                  from={from}
                  to={to}
                  glyph={beat.glyph}
                  motion={beat.motion}
                  said={beat.did}
                  brought={beat.handed}
                  clash={beat.conflict}
                />
                <div className="studio-node-end">
                  <span className="studio-node-time">{formatRelativeTime(node.timestampIso)}</span>
                  <span onClick={(ev) => ev.stopPropagation()}>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        onSelectNode(node.nodeId);
                        setExpandedId(isOpen ? null : node.nodeId);
                      }}
                    >
                      {isOpen ? '收起' : '展开'}
                    </Button>
                  </span>
                </div>
                {isOpen ? (
                  <div className="studio-node-fold">
                    <StudioColleagueDrawer
                      state={state}
                      stageId={node.stageId}
                      snapshotId={node.snapshotId}
                      perspective={perspective}
                      onSubmitDecision={onSubmitDecision}
                      onPostComment={onPostComment}
                      onClose={() => setExpandedId(null)}
                    />
                  </div>
                ) : null}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
