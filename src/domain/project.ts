/**
 * @file project.ts
 * @description 项目级 Agent 团队与项目配置模型。
 *
 * 关键约束：
 * - `AgentTeamTemplate` 由管理员创建，只作为项目创建时的模板。
 * - 创建项目时把模板中的每个岗位 Agent 复制为项目内 `ProjectAgent`；
 *   项目内 Agent 的知识库、插件、参数互不影响，也不回写团队模板。
 * - 所有成员操作都必须带 `projectId`；认领与门禁都以项目为作用域。
 */

export interface AgentTeamSlot {
  /** 岗位槽位：标准流程为 STAGE_1_PM / STAGE_2_PD / ...，也允许自定义。 */
  readonly slotId: string;
  readonly slotName: string;
  /** 模板中绑定的 AgentProfileId。 */
  readonly agentId: string;
}

export interface AgentTeamTemplate {
  readonly agentTeamId: string;
  readonly name: string;
  readonly description: string;
  readonly teamId: string;
  readonly teamName: string;
  readonly slots: ReadonlyArray<AgentTeamSlot>;
  readonly createdByUserId: string;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
}

/** 项目内 Agent 实例：配置是本项目私有的，不与其他项目共享。 */
export interface ProjectAgent {
  readonly projectAgentId: string;
  readonly slotId: string;
  readonly slotName: string;
  /** 来源模板 AgentProfileId，仅用于追溯。 */
  readonly sourceAgentId: string;
  readonly name: string;
  readonly avatarEmoji: string;
  readonly accentColor: string;
  readonly roleTitle: string;
  readonly knowledgeBaseIds: ReadonlyArray<string>;
  readonly pluginIds: ReadonlyArray<string>;
  readonly skillIds: ReadonlyArray<string>;
  readonly configVersion: number;
  readonly claimedByUserId: string | null;
  readonly claimedAtIso: string | null;
  readonly updatedAtIso: string;
}

export interface Project {
  readonly projectId: string;
  readonly name: string;
  readonly description: string;
  readonly teamId: string;
  readonly teamName: string;
  readonly agentTeamId: string;
  readonly createdByUserId: string;
  readonly agents: ReadonlyArray<ProjectAgent>;
  readonly runIds: ReadonlyArray<string>;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
}

export interface ProjectAgentConfigPatch {
  readonly knowledgeBaseIds?: ReadonlyArray<string>;
  readonly pluginIds?: ReadonlyArray<string>;
  readonly skillIds?: ReadonlyArray<string>;
}

/**
 * 项目内 Agent 使用 `proj_` 前缀的独立 ProfileId。
 * 这些副本只服务某一个项目的运行蓝图，不能进入可复用 Agent 目录。
 */
export function isProjectScopedAgentId(agentId: string): boolean {
  return agentId.startsWith('proj_');
}
