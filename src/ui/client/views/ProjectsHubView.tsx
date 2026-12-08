/**
 * @file ProjectsHubView.tsx
 * @description 「项目与成果 › 团队项目」视图：
 * - 普通 Team 成员自动看到自己所属 Team 的全部项目；
 * - 管理员可以看到全部 Team 的项目并按 Team 筛选；
 * - 每张卡片展示 Team 归属、当前进度、以及直达「今天舞台」与「Agent 对话」两个快捷入口。
 */

import { useMemo, useState } from 'react';
import { ProjectAgentConfigModal } from '../components/ProjectAgentConfigModal.tsx';
import type { ProjectAgentDto } from '../types.ts';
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
  onClaimAgent,
  onReleaseAgent,
  onUpdateAgentConfig,
}: {
  state: DashboardStateDto;
  onEnterRun: (runId: string) => void;
  onOpenDialogues?: (runId: string) => void;
  onOpenNewProposal?: () => void;
  onClaimAgent?: (projectId: string, slotId: string) => void;
  onReleaseAgent?: (projectId: string, slotId: string) => void;
  onUpdateAgentConfig?: (
    projectId: string,
    slotId: string,
    patch: {
      knowledgeBaseIds: ReadonlyArray<string>;
      pluginIds: ReadonlyArray<string>;
      skillIds: ReadonlyArray<string>;
    },
  ) => void;
}) {
  const currentRunId = state.run?.runId;
  const currentUser = state.rbacContext?.currentUser;
  const isAdmin = Boolean(currentUser?.isAdmin);
  const currentUserId = currentUser?.userId;
  const runs = useMemo(() => state.allRunsList ?? [], [state.allRunsList]);
  const projects = state.projects ?? [];
  const [teamFilter, setTeamFilter] = useState<string>('ALL');
  const [configTarget, setConfigTarget] = useState<{
    projectId: string;
    projectName: string;
    agent: ProjectAgentDto;
  } | null>(null);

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

  const visibleProjects = useMemo(() => {
    if (!isAdmin || teamFilter === 'ALL') {
      return projects;
    }
    return projects.filter((project) => project.teamId === teamFilter);
  }, [isAdmin, projects, teamFilter]);

  const title = isAdmin ? '全部 Team 的项目' : `${currentUser?.teamName ?? '我的 Team'}的项目`;

  return (
    <>
      <Panel
        title={title}
        subtitle={`共 ${filteredRuns.length} 个项目 · 点卡片进入今天舞台，或直接查看总控与各 Agent 的对话历史`}
        actions={
          isAdmin && onOpenNewProposal ? (
            <Button size="sm" variant="primary" onClick={onOpenNewProposal}>
              ＋ 创建项目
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

          {visibleProjects.length > 0 ? (
            <div style={{ display: 'grid', gap: 10 }}>
              <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--cz-ink-2)' }}>
                项目级 Agent 团队
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                  gap: 10,
                }}
              >
                {visibleProjects.map((project) => {
                  const lastRunId = project.runIds[project.runIds.length - 1];
                  return (
                    <article
                      key={project.projectId}
                      style={{
                        border: '1px solid var(--cz-line)',
                        borderRadius: 14,
                        padding: 14,
                        background: 'var(--cz-surface)',
                        display: 'grid',
                        gap: 7,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <strong style={{ fontSize: 14 }}>{project.name}</strong>
                        <StatusChip tone="brand">{project.teamName}</StatusChip>
                      </div>
                      <p style={{ margin: 0, fontSize: 11.5, color: 'var(--cz-ink-2)' }}>
                        {project.description}
                      </p>
                      <div style={{ display: 'grid', gap: 5 }}>
                        {project.agents.map((agent) => {
                          const claimedByMe = agent.claimedByUserId === currentUserId;
                          const claimedByOther = Boolean(agent.claimedByUserId) && !claimedByMe;
                          return (
                            <div
                              key={agent.slotId}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 6,
                                fontSize: 10.5,
                                padding: '4px 6px',
                                borderRadius: 8,
                                background: 'var(--cz-surface-2)',
                              }}
                            >
                              <span>{agent.avatarEmoji}</span>
                              <span style={{ flex: 1 }}>{agent.slotName}</span>
                              {claimedByMe ? (
                                <StatusChip tone="success">我认领</StatusChip>
                              ) : claimedByOther ? (
                                <StatusChip tone="neutral">已被认领</StatusChip>
                              ) : (
                                <StatusChip tone="warn">可认领</StatusChip>
                              )}
                              {!agent.claimedByUserId && onClaimAgent ? (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => onClaimAgent(project.projectId, agent.slotId)}
                                >
                                  认领
                                </Button>
                              ) : null}
                              {(claimedByMe || isAdmin) && agent.claimedByUserId ? (
                                <>
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() =>
                                      setConfigTarget({
                                        projectId: project.projectId,
                                        projectName: project.name,
                                        agent,
                                      })
                                    }
                                  >
                                    配置
                                  </Button>
                                  {onReleaseAgent ? (
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() =>
                                        onReleaseAgent(project.projectId, agent.slotId)
                                      }
                                    >
                                      释放
                                    </Button>
                                  ) : null}
                                </>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                      <div style={{ fontSize: 10.5, color: 'var(--cz-ink-3)' }}>
                        {project.agents.length} 个项目级 Agent · 运行 {project.runIds.length} 次
                      </div>
                      <Inline>
                        {lastRunId ? (
                          <Button size="sm" variant="primary" onClick={() => onEnterRun(lastRunId)}>
                            打开项目
                          </Button>
                        ) : (
                          <StatusChip tone="warn">尚未启动</StatusChip>
                        )}
                        {isAdmin ? (
                          <StatusChip tone="neutral">
                            项目 ID {project.projectId.slice(-6)}
                          </StatusChip>
                        ) : null}
                      </Inline>
                    </article>
                  );
                })}
              </div>
            </div>
          ) : null}

          {filteredRuns.length === 0 ? (
            <EmptyState
              icon="folder"
              title="当前 Team 还没有项目"
              description="项目由管理员创建；普通成员进入项目后认领 Agent。"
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
      <ProjectAgentConfigModal
        open={Boolean(configTarget)}
        projectName={configTarget?.projectName ?? ''}
        agent={configTarget?.agent ?? null}
        knowledgeBases={state.knowledgeBases ?? []}
        plugins={state.availablePlugins ?? []}
        skills={state.skillCatalog ?? []}
        onClose={() => setConfigTarget(null)}
        onSave={(patch) => {
          if (configTarget && onUpdateAgentConfig) {
            onUpdateAgentConfig(configTarget.projectId, configTarget.agent.slotId, patch);
          }
          setConfigTarget(null);
        }}
      />
    </>
  );
}
