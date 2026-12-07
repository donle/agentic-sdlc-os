/**
 * @file rbac.ts
 * @description 企业级多层级用户体系与基于角色的访问控制 (RBAC) 领域模型。
 *
 * 设计层级：
 * 1. 访客：未登录。只看对外首页和示例效果，进不了工作室、市集或别人的项目。
 * 2. 成员 (`STAGE_SPECIALIST`)：登录后进入自己的工作室，可在配置市集里挑选 Agent 并组成自己的小队。
 * 3. 管理员 (`PROJECT_ADMIN`)：在成员能力之外，管理账号层级、工作流规矩，并可代任其他成员。
 */

import { AgentRole, WorkflowStageId } from './enums.ts';

/**
 * 用户层级枚举：顶层管理员 vs 环节专业员工
 */
export const UserHierarchyTier = {
  PROJECT_ADMIN: 'PROJECT_ADMIN',
  STAGE_SPECIALIST: 'STAGE_SPECIALIST',
} as const;
export type UserHierarchyTier = (typeof UserHierarchyTier)[keyof typeof UserHierarchyTier];

/**
 * 员工专长领域枚举
 */
export const SpecialistDomain = {
  GLOBAL_ADMINISTRATION: 'GLOBAL_ADMINISTRATION',
  PRODUCT_MANAGEMENT: 'PRODUCT_MANAGEMENT',
  PRODUCT_DESIGN_UX: 'PRODUCT_DESIGN_UX',
  SYSTEM_ARCHITECTURE: 'SYSTEM_ARCHITECTURE',
  SOFTWARE_ENGINEERING: 'SOFTWARE_ENGINEERING',
  QUALITY_ASSURANCE: 'QUALITY_ASSURANCE',
  DATA_ANALYTICS: 'DATA_ANALYTICS',
} as const;
export type SpecialistDomain = (typeof SpecialistDomain)[keyof typeof SpecialistDomain];

/**
 * 系统预置的细粒度权限码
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
 * 企业用户账号实体
 */
export class EnterpriseUserAccount {
  public readonly userId: string;
  public readonly displayName: string;
  public readonly jobTitle: string;
  public readonly department: string;
  public readonly teamId: string;
  public readonly teamName: string;
  public readonly tier: UserHierarchyTier;
  public readonly specialistDomain: SpecialistDomain;
  public readonly counterpartAgentRole: AgentRole;
  public readonly ownedStageIds: ReadonlyArray<WorkflowStageId>;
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
    specialistDomain: SpecialistDomain;
    counterpartAgentRole: AgentRole;
    ownedStageIds: ReadonlyArray<WorkflowStageId>;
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
    this.specialistDomain = params.specialistDomain;
    this.counterpartAgentRole = params.counterpartAgentRole;
    this.ownedStageIds = [...params.ownedStageIds];
    this.permissions = [...params.permissions];
    this.avatarBadge = params.avatarBadge;
  }

  public isProjectAdmin(): boolean {
    return this.tier === UserHierarchyTier.PROJECT_ADMIN;
  }

  public hasPermission(code: SystemPermissionCode): boolean {
    return this.permissions.includes(code);
  }

  public ownsStage(stageId: WorkflowStageId): boolean {
    return this.isProjectAdmin() || this.ownedStageIds.includes(stageId);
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
      specialistDomain: this.specialistDomain,
      counterpartAgentRole: this.counterpartAgentRole,
      ownedStageIds: this.ownedStageIds,
      permissions: this.permissions,
      avatarBadge: this.avatarBadge,
      isProjectAdmin: this.isProjectAdmin(),
    };
  }
}

/**
 * 针对某一特定阶段门禁的权限评估结果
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
