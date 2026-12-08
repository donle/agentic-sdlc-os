/**
 * @file rbac.ts
 * @description 用户权限模型。
 *
 * 用户系统只有两种身份：
 * 1. `ADMIN`：管理员。管理账号、Agent 团队、项目、工作流与全局门禁。
 * 2. `MEMBER`：普通成员。进入团队项目、认领项目内 Agent、管理已认领 Agent 的
 *    项目级知识库/插件，并在该 Agent 的门禁上留言、Approve / Reject。
 *
 * Agent 的岗位（PM / PD / Tech Lead / Engineer / QA / DA 或自定义角色）属于
 * `AgentProfile` / `AgentTeam` 域，不再写入用户账号，也不再用用户字段判断阶段归属。
 */

import { WorkflowStageId } from './enums.ts';

/** 用户身份：只有管理员与普通成员。 */
export const UserHierarchyTier = {
  ADMIN: 'ADMIN',
  MEMBER: 'MEMBER',
} as const;
export type UserHierarchyTier = (typeof UserHierarchyTier)[keyof typeof UserHierarchyTier];

/** 兼容旧账号数据的只读映射（仅迁移期使用）。 */
export function normalizeUserTier(raw: unknown): UserHierarchyTier {
  const value = typeof raw === 'string' ? raw.trim().toUpperCase() : '';
  if (value === 'ADMIN' || value === 'PROJECT_ADMIN') {
    return UserHierarchyTier.ADMIN;
  }
  return UserHierarchyTier.MEMBER;
}

/**
 * 系统预置的细粒度权限码。
 * 用户级权限只区分管理员与成员；Agent/项目范围的权限由项目认领（ProjectAgentClaim）判定。
 */
export const SystemPermissionCode = {
  VIEW_SHARED_WORKFLOW: 'VIEW_SHARED_WORKFLOW',
  CREATE_PROPOSAL: 'CREATE_PROPOSAL',
  APPROVE_ASSIGNED_STAGE_GATE: 'APPROVE_ASSIGNED_STAGE_GATE',
  ADMIN_OVERRIDE_ANY_GATE: 'ADMIN_OVERRIDE_ANY_GATE',
  INVOKE_SUPERVISOR_ROLLBACK: 'INVOKE_SUPERVISOR_ROLLBACK',
  EXECUTE_SANDBOX_VERIFICATION: 'EXECUTE_SANDBOX_VERIFICATION',
  MANAGE_WORKFLOW_DSL_AND_GUARDRAILS: 'MANAGE_WORKFLOW_DSL_AND_GUARDRAILS',
  MANAGE_RBAC_POLICY: 'MANAGE_RBAC_POLICY',
  /** 登录成员可进入配置市集，安装 Agent 并组成自己的小队 */
  COMPOSE_SQUAD: 'COMPOSE_SQUAD',
} as const;
export type SystemPermissionCode = (typeof SystemPermissionCode)[keyof typeof SystemPermissionCode];

export interface ProjectTeamSpec {
  readonly teamId: string;
  readonly teamName: string;
  readonly description: string;
}

export const DEFAULT_PROJECT_TEAMS: ReadonlyArray<ProjectTeamSpec> = [
  {
    teamId: 'team-core-platform',
    teamName: '核心产品与协同研发 Team',
    description: '负责研发协同、权限治理与平台能力',
  },
  {
    teamId: 'team-fintech',
    teamName: '金融清分与结算 Team',
    description: '负责多币种清分、资金对账与账务合规',
  },
  {
    teamId: 'team-growth-bi',
    teamName: '商业智能与增长 Team',
    description: '负责数据分析、运营看板与增长工具',
  },
];

export function resolveTeamMeta(
  teamId?: string | null,
  teamName?: string | null,
): { readonly teamId: string; readonly teamName: string } {
  const cleanId = teamId?.trim() || '';
  const cleanName = teamName?.trim() || '';
  const matched =
    (cleanId ? DEFAULT_PROJECT_TEAMS.find((t) => t.teamId === cleanId) : undefined) ??
    (cleanName ? DEFAULT_PROJECT_TEAMS.find((t) => t.teamName === cleanName) : undefined);
  if (matched) {
    return {
      teamId: cleanId || matched.teamId,
      teamName: cleanName || matched.teamName,
    };
  }
  if (cleanId) {
    return {
      teamId: cleanId,
      teamName: cleanName || cleanId,
    };
  }
  return {
    teamId: DEFAULT_PROJECT_TEAMS[0].teamId,
    teamName: DEFAULT_PROJECT_TEAMS[0].teamName,
  };
}

/**
 * 用户账号实体。
 *
 * 注意：这里不再保存 `specialistDomain` / `counterpartAgentRole` / `ownedStageIds`。
 * 这些概念属于 Agent 资产或项目级认领，不属于用户。
 */
export class EnterpriseUserAccount {
  public readonly userId: string;
  public readonly displayName: string;
  public readonly jobTitle: string;
  public readonly department: string;
  public readonly teamId: string;
  public readonly teamName: string;
  public readonly tier: UserHierarchyTier;
  public readonly permissions: ReadonlyArray<SystemPermissionCode>;
  public readonly avatarBadge: string;

  public constructor(params: {
    userId: string;
    displayName: string;
    jobTitle: string;
    department: string;
    teamId?: string;
    teamName?: string;
    tier: UserHierarchyTier;
    permissions: ReadonlyArray<SystemPermissionCode>;
    avatarBadge: string;
  }) {
    const team = resolveTeamMeta(params.teamId, params.teamName);
    this.userId = params.userId;
    this.displayName = params.displayName;
    this.jobTitle = params.jobTitle;
    this.department = params.department;
    this.teamId = team.teamId;
    this.teamName = team.teamName;
    this.tier = params.tier;
    this.permissions = [...params.permissions];
    this.avatarBadge = params.avatarBadge;
  }

  public isAdmin(): boolean {
    return this.tier === UserHierarchyTier.ADMIN;
  }

  public hasPermission(code: SystemPermissionCode): boolean {
    return this.isAdmin() || this.permissions.includes(code);
  }

  public toSerializableRecord(): Record<string, unknown> {
    return {
      userId: this.userId,
      displayName: this.displayName,
      jobTitle: this.jobTitle,
      department: this.department,
      teamId: this.teamId,
      teamName: this.teamName,
      tier: this.tier,
      permissions: this.permissions,
      avatarBadge: this.avatarBadge,
      isAdmin: this.isAdmin(),
      isProjectAdmin: this.isAdmin(),
    };
  }
}

/**
 * 针对某一特定阶段门禁的权限评估结果。
 * 用户级只判断管理员；具体项目中的认领人权限由 ProjectAccessService 叠加。
 */
export interface StageAccessEvaluation {
  readonly stageId: WorkflowStageId;
  readonly canViewSharedArtifact: boolean;
  readonly canApproveOrArbitrate: boolean;
  readonly isDirectDomainOwner: boolean;
  readonly isAdminOverride: boolean;
  readonly requiredSpecialistRoles: ReadonlyArray<string>;
  readonly denialReason: string | null;
}
