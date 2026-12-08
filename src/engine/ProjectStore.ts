/**
 * @file ProjectStore.ts
 * @description 项目级 Agent 团队与项目配置仓库（JSON 单机持久化）。
 *
 * 设计要点：
 * - AgentTeamTemplate 是管理员创建的模板；
 * - Project 创建时把模板槽位展开为项目内 ProjectAgent，此后配置完全独立；
 * - 项目与 run 的关联保存在 Project.runIds，所有查询都以 projectId 为作用域。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import type {
  AgentTeamSlot,
  AgentTeamTemplate,
  Project,
  ProjectAgent,
  ProjectAgentConfigPatch,
} from '../domain/project.ts';

interface ProjectStoreSnapshot {
  readonly schemaVersion: string;
  readonly agentTeams: ReadonlyArray<AgentTeamTemplate>;
  readonly projects: ReadonlyArray<Project>;
}

export class ProjectStore {
  private readonly filePath: string;
  private readonly agentTeams = new Map<string, AgentTeamTemplate>();
  private readonly projects = new Map<string, Project>();
  private readonly now: () => string;

  public constructor(filePath?: string, options?: { readonly now?: () => string }) {
    this.filePath = filePath ?? path.resolve(process.cwd(), '.runtime-data', 'projects.json');
    this.now = options?.now ?? (() => new Date().toISOString());
    this.load();
  }

  private load(): void {
    if (!fs.existsSync(this.filePath)) {
      return;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as ProjectStoreSnapshot;
      for (const team of parsed.agentTeams ?? []) {
        if (team?.agentTeamId) {
          this.agentTeams.set(team.agentTeamId, team);
        }
      }
      for (const project of parsed.projects ?? []) {
        if (project?.projectId) {
          this.projects.set(project.projectId, project);
        }
      }
    } catch {
      // 损坏的项目文件不阻塞启动；后续写入会覆盖为合法 JSON。
    }
  }

  private persist(): void {
    const dir = path.dirname(this.filePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const snapshot: ProjectStoreSnapshot = {
      schemaVersion: '1.0.0',
      agentTeams: [...this.agentTeams.values()],
      projects: [...this.projects.values()],
    };
    const tmp = `${this.filePath}.tmp-${process.pid}-${Date.now()}`;
    fs.writeFileSync(tmp, JSON.stringify(snapshot, null, 2), 'utf-8');
    fs.renameSync(tmp, this.filePath);
  }

  private nextId(prefix: string): string {
    return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  }

  public createAgentTeam(input: {
    name: string;
    description?: string;
    teamId: string;
    teamName: string;
    slots: ReadonlyArray<AgentTeamSlot>;
    createdByUserId: string;
  }): AgentTeamTemplate {
    const name = input.name.trim();
    if (!name) {
      throw new Error('Agent 团队名称不能为空');
    }
    if (input.slots.length === 0) {
      throw new Error('Agent 团队至少需要一个岗位 Agent');
    }
    const seen = new Set<string>();
    const slots = input.slots.map((slot) => {
      const slotId = slot.slotId.trim();
      const slotName = slot.slotName.trim();
      const agentId = slot.agentId.trim();
      if (!slotId || !slotName || !agentId) {
        throw new Error('Agent 团队岗位缺少 slotId / slotName / agentId');
      }
      if (seen.has(slotId)) {
        throw new Error(`Agent 团队存在重复岗位: ${slotId}`);
      }
      seen.add(slotId);
      return { slotId, slotName, agentId };
    });
    const now = this.now();
    const team: AgentTeamTemplate = {
      agentTeamId: this.nextId('ATEAM'),
      name,
      description: (input.description ?? '').trim(),
      teamId: input.teamId,
      teamName: input.teamName,
      slots,
      createdByUserId: input.createdByUserId,
      createdAtIso: now,
      updatedAtIso: now,
    };
    this.agentTeams.set(team.agentTeamId, team);
    this.persist();
    return team;
  }

  public updateAgentTeam(
    agentTeamId: string,
    patch: {
      name?: string;
      description?: string;
      slots?: ReadonlyArray<AgentTeamSlot>;
    },
  ): AgentTeamTemplate {
    const existing = this.agentTeams.get(agentTeamId);
    if (!existing) {
      throw new Error(`未找到 Agent 团队: ${agentTeamId}`);
    }
    const next: AgentTeamTemplate = {
      ...existing,
      ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
      ...(patch.description !== undefined ? { description: patch.description.trim() } : {}),
      ...(patch.slots !== undefined ? { slots: [...patch.slots] } : {}),
      updatedAtIso: this.now(),
    };
    this.agentTeams.set(next.agentTeamId, next);
    this.persist();
    return next;
  }

  public listAgentTeams(): ReadonlyArray<AgentTeamTemplate> {
    return [...this.agentTeams.values()];
  }

  public getAgentTeam(agentTeamId: string): AgentTeamTemplate | undefined {
    return this.agentTeams.get(agentTeamId);
  }

  public createProject(input: {
    projectId?: string;
    name: string;
    description: string;
    teamId: string;
    teamName: string;
    agentTeamId: string;
    createdByUserId: string;
    agents: ReadonlyArray<ProjectAgent>;
  }): Project {
    const name = input.name.trim();
    const description = input.description.trim();
    if (!name) {
      throw new Error('项目名称不能为空');
    }
    if (!description) {
      throw new Error('项目任务描述不能为空');
    }
    if (!this.agentTeams.has(input.agentTeamId)) {
      throw new Error(`未找到 Agent 团队: ${input.agentTeamId}`);
    }
    if (input.agents.length === 0) {
      throw new Error('项目至少需要一个项目级 Agent');
    }
    const now = this.now();
    const project: Project = {
      projectId: input.projectId ?? this.nextId('PRJ'),
      name,
      description,
      teamId: input.teamId,
      teamName: input.teamName,
      agentTeamId: input.agentTeamId,
      createdByUserId: input.createdByUserId,
      agents: [...input.agents],
      runIds: [],
      createdAtIso: now,
      updatedAtIso: now,
    };
    this.projects.set(project.projectId, project);
    this.persist();
    return project;
  }

  public listProjects(): ReadonlyArray<Project> {
    return [...this.projects.values()].sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
  }

  public getProject(projectId: string): Project | undefined {
    return this.projects.get(projectId);
  }

  public findProjectByRunId(runId: string): Project | undefined {
    return [...this.projects.values()].find((project) => project.runIds.includes(runId));
  }

  public attachRun(projectId: string, runId: string): Project {
    const existing = this.projects.get(projectId);
    if (!existing) {
      throw new Error(`未找到项目: ${projectId}`);
    }
    if (existing.runIds.includes(runId)) {
      return existing;
    }
    const next: Project = {
      ...existing,
      runIds: [...existing.runIds, runId],
      updatedAtIso: this.now(),
    };
    this.projects.set(projectId, next);
    this.persist();
    return next;
  }

  public claimAgent(projectId: string, slotId: string, userId: string): Project {
    const existing = this.projects.get(projectId);
    if (!existing) {
      throw new Error(`未找到项目: ${projectId}`);
    }
    const index = existing.agents.findIndex((agent) => agent.slotId === slotId);
    if (index < 0) {
      throw new Error(`项目内不存在岗位 Agent: ${slotId}`);
    }
    const current = existing.agents[index];
    if (current.claimedByUserId && current.claimedByUserId !== userId) {
      throw new Error('该 Agent 已被其他成员认领，不能抢占');
    }
    if (current.claimedByUserId === userId) {
      return existing;
    }
    const updated: ProjectAgent = {
      ...current,
      claimedByUserId: userId,
      claimedAtIso: this.now(),
      updatedAtIso: this.now(),
    };
    const next: Project = {
      ...existing,
      agents: existing.agents.map((agent, i) => (i === index ? updated : agent)),
      updatedAtIso: this.now(),
    };
    this.projects.set(projectId, next);
    this.persist();
    return next;
  }

  public releaseAgent(
    projectId: string,
    slotId: string,
    actorUserId: string,
    isAdmin: boolean,
  ): Project {
    const existing = this.projects.get(projectId);
    if (!existing) {
      throw new Error(`未找到项目: ${projectId}`);
    }
    const index = existing.agents.findIndex((agent) => agent.slotId === slotId);
    if (index < 0) {
      throw new Error(`项目内不存在岗位 Agent: ${slotId}`);
    }
    const current = existing.agents[index];
    if (!current.claimedByUserId) {
      throw new Error('该 Agent 尚未被认领，不能释放');
    }
    if (!isAdmin && current.claimedByUserId !== actorUserId) {
      throw new Error('只有认领人或管理员可以释放该 Agent');
    }
    const updated: ProjectAgent = {
      ...current,
      claimedByUserId: null,
      claimedAtIso: null,
      updatedAtIso: this.now(),
    };
    const next: Project = {
      ...existing,
      agents: existing.agents.map((agent, i) => (i === index ? updated : agent)),
      updatedAtIso: this.now(),
    };
    this.projects.set(projectId, next);
    this.persist();
    return next;
  }

  public updateProjectAgent(
    projectId: string,
    slotId: string,
    patch: ProjectAgentConfigPatch,
  ): Project {
    const existing = this.projects.get(projectId);
    if (!existing) {
      throw new Error(`未找到项目: ${projectId}`);
    }
    const index = existing.agents.findIndex((agent) => agent.slotId === slotId);
    if (index < 0) {
      throw new Error(`项目内不存在岗位 Agent: ${slotId}`);
    }
    const current = existing.agents[index];
    const updated: ProjectAgent = {
      ...current,
      ...(patch.knowledgeBaseIds !== undefined
        ? { knowledgeBaseIds: [...patch.knowledgeBaseIds] }
        : {}),
      ...(patch.pluginIds !== undefined ? { pluginIds: [...patch.pluginIds] } : {}),
      ...(patch.skillIds !== undefined ? { skillIds: [...patch.skillIds] } : {}),
      configVersion: current.configVersion + 1,
      updatedAtIso: this.now(),
    };
    const agents = existing.agents.map((agent, i) => (i === index ? updated : agent));
    const next: Project = {
      ...existing,
      agents,
      updatedAtIso: this.now(),
    };
    this.projects.set(projectId, next);
    this.persist();
    return next;
  }

  public exportSnapshot(): ProjectStoreSnapshot {
    return {
      schemaVersion: '1.0.0',
      agentTeams: [...this.agentTeams.values()],
      projects: [...this.projects.values()],
    };
  }
}
