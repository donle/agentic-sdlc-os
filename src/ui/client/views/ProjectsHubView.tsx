/**
 * @file ProjectsHubView.tsx
 * @description 「项目与成果 › 团队项目」视图：
 * - 普通 Team 成员自动看到自己所属 Team 的全部项目；
 * - 管理员可以看到全部 Team 的项目并按 Team 筛选；
 * - 每张卡片展示 Team 归属、当前进度、以及直达「今天舞台」与「Agent 对话」两个快捷入口。
 */

import { useMemo, useState } from 'react';
import {
  Button,
  Card,
  EmptyState,
  Inline,
  Meter,
  Panel,
  Stack,
  StatusChip,
  Text,
} from '../../kit/index.ts';
import { AgentAvatar } from '../components/AgentAvatar.tsx';
import { personaFor } from '../lib/agentPersona.ts';
import { chineseStageTitle, humanizeText } from '../lib/plainLanguage.ts';
import type { DashboardStateDto } from '../types.ts';

function statusMeta(status: string): {
  readonly label: string;
  readonly tone: 'success' | 'danger' | 'warn' | 'brand';
} {
  switch (status) {
    case 'COMPLETED':
      return { label: '已做完', tone: 'success' };
    case 'ABORTED':
    case 'ABORTED_TOKEN_BUDGET':
      return { label: '卡住了 · 需要处理', tone: 'danger' };
    case 'PAUSED_AT_HUMAN_GATE':
      return { label: '等你确认', tone: 'warn' };
    default:
      return { label: '推进中', tone: 'brand' };
  }
}

export function ProjectsHubView({
  state,
  onEnterRun,
  onOpenDialogues,
  onOpenNewProposal,
}: {
  state: DashboardStateDto;
  onEnterRun: (runId: string) => void;
  onOpenDialogues?: (runId: string) => void;
  onOpenNewProposal?: () => void;
}) {
  const currentRunId = state.run?.runId;
  const currentUser = state.rbacContext?.currentUser;
  const isAdmin = Boolean(currentUser?.isProjectAdmin);
  const runs = useMemo(() => state.allRunsList ?? [], [state.allRunsList]);
  const [teamFilter, setTeamFilter] = useState<string>('ALL');

  const teamsInRuns = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of state.availableTeams ?? []) {
      map.set(t.teamId, t.teamName);
    }
    for (const r of runs) {
      if (r.teamId) {
        map.set(r.teamId, r.teamName ?? r.teamId);
      }
    }
    return Array.from(map.entries()).map(([teamId, teamName]) => ({ teamId, teamName }));
  }, [runs, state.availableTeams]);

  const filteredRuns = useMemo(() => {
    if (!isAdmin || teamFilter === 'ALL') {
      return runs;
    }
    return runs.filter((r) => (r.teamId ?? 'team-core-platform') === teamFilter);
  }, [isAdmin, runs, teamFilter]);

  const title = isAdmin ? '全部 Team 的项目' : `${currentUser?.teamName ?? '我的 Team'}的项目`;

  return (
    <Panel
      title={title}
      subtitle={`共 ${filteredRuns.length} 个项目 · 点卡片进入今天舞台，或直接查看总控与各 Agent 的对话历史`}
      actions={
        onOpenNewProposal ? (
          <Button size="sm" variant="primary" onClick={onOpenNewProposal}>
            ＋ 开个新项目
          </Button>
        ) : undefined
      }
    >
      <Stack gap="normal">
        {isAdmin && teamsInRuns.length > 1 ? (
          <div className="cz-team-filter-bar" role="tablist" aria-label="按 Team 筛选项目">
            <button
              type="button"
              className={teamFilter === 'ALL' ? 'is-active' : ''}
              onClick={() => setTeamFilter('ALL')}
            >
              全部 Team（{runs.length}）
            </button>
            {teamsInRuns.map((t) => {
              const cnt = runs.filter(
                (r) => (r.teamId ?? 'team-core-platform') === t.teamId,
              ).length;
              return (
                <button
                  key={t.teamId}
                  type="button"
                  className={teamFilter === t.teamId ? 'is-active' : ''}
                  onClick={() => setTeamFilter(t.teamId)}
                >
                  {t.teamName}（{cnt}）
                </button>
              );
            })}
          </div>
        ) : null}

        {filteredRuns.length === 0 ? (
          <EmptyState
            icon="folder"
            title="当前 Team 还没有项目"
            description="点右上角的「＋ 开个新项目」，挑个例子或者填个新点子就能开始。"
          />
        ) : (
          <div className="project-portfolio-grid">
            {filteredRuns.map((item) => {
              const isCurrent = item.runId === currentRunId;
              const completed = item.completedStagesCount ?? 1;
              const total = item.totalStagesCount ?? 6;
              const percent = Math.min(100, Math.round((completed / total) * 100));
              const stageTitle = item.currentStageId
                ? chineseStageTitle(item.currentStageId)
                : '已全部完成';
              const stagePersona = personaFor(item.currentStageId ?? 'STAGE_5_DA');
              const badge = statusMeta(item.status);

              return (
                <Card
                  key={item.runId}
                  className={isCurrent ? 'project-card-current' : undefined}
                  title={
                    <Inline className="m-between" wrap>
                      <Inline>
                        <AgentAvatar
                          roleOrStage={item.currentStageId ?? 'SUPERVISOR_AGENT'}
                          size="sm"
                          mood={
                            item.status === 'PAUSED_AT_HUMAN_GATE'
                              ? 'waiting'
                              : item.status === 'COMPLETED'
                                ? 'celebrating'
                                : 'working'
                          }
                          showMoodBadge
                        />
                        <Text variant="h3" clamp="1">
                          {item.title}
                        </Text>
                      </Inline>
                      <StatusChip tone={badge.tone} dot>
                        {badge.label}
                      </StatusChip>
                    </Inline>
                  }
                  subtitle={`${item.teamName ?? '核心产品与协同研发 Team'} · 正由 ${stagePersona.personName} 负责`}
                  footer={
                    <Inline className="m-between" wrap>
                      <Inline>
                        <StatusChip tone="neutral">{item.commentsCount ?? 0} 条讨论</StatusChip>
                      </Inline>
                      <Inline>
                        {onOpenDialogues ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => onOpenDialogues(item.runId)}
                          >
                            💬 Agent 对话
                          </Button>
                        ) : null}
                        <Button
                          size="sm"
                          variant={isCurrent ? 'success' : 'primary'}
                          onClick={() => onEnterRun(item.runId)}
                        >
                          {isCurrent ? '当前查看 · 进舞台 →' : '进入项目 →'}
                        </Button>
                      </Inline>
                    </Inline>
                  }
                >
                  <Stack gap="tight">
                    <Text variant="sm" tone="secondary" clamp="2">
                      {humanizeText(item.summary)}
                    </Text>
                    <Stack gap="tight">
                      <Inline className="m-between">
                        <Text variant="xs" tone="secondary">
                          当前做到：<strong>{stageTitle}</strong>
                        </Text>
                        <Text variant="xs" mono>
                          {completed}/{total} 步 ({percent}%)
                        </Text>
                      </Inline>
                      <Meter
                        value={percent}
                        max={100}
                        tone={item.status === 'COMPLETED' ? 'success' : 'brand'}
                        label={`进度 ${percent}%`}
                      />
                    </Stack>
                  </Stack>
                </Card>
              );
            })}
          </div>
        )}
      </Stack>
    </Panel>
  );
}
