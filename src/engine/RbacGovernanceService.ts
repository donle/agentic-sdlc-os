/**
 * @file RbacGovernanceService.ts
 * @description 用户权限治理服务。
 *
 * 用户只有两级：管理员 `ADMIN` 与普通成员 `MEMBER`。
 * Agent 的岗位（PM/PD/Tech Lead/Engineer/QA/DA 或自定义角色）由 AgentProfile /
 * AgentTeam 表达；不再把 Agent 岗位写进用户账号，也不再用“用户负责阶段”判断门禁。
 *
 * 普通成员的门禁参与权由项目级 Agent 认领（ProjectAgentClaim）决定；本服务只负责
 * 用户身份、启停、管理员权限和共享只读视图。
 */

import { AgentRegistry } from '../agents/AgentRegistry.ts';
import {
  EnterpriseUserAccount,
  SystemPermissionCode,
  UserHierarchyTier,
  type StageAccessEvaluation,
} from '../domain/rbac.ts';
import { WorkflowStageId } from '../domain/enums.ts';

export class RbacGovernanceService {
  private readonly users: Map<string, EnterpriseUserAccount>;
  private readonly disabledUserIds: Set<string>;
  private allowMemberCrossStageRollback: boolean;
  private readonly agentRegistry: AgentRegistry;

  public constructor(agentRegistry?: AgentRegistry) {
    this.agentRegistry = agentRegistry ?? AgentRegistry.default();
    this.users = new Map<string, EnterpriseUserAccount>();
    this.disabledUserIds = new Set<string>();
    this.allowMemberCrossStageRollback = true;
    this.seedEnterpriseRoster();
  }

  /** 管理员拥有全部权限码；普通成员只有共享查看与组队能力。 */
  public static derivePermissionsForRole(
    tier: UserHierarchyTier | string,
  ): ReadonlyArray<SystemPermissionCode> {
    if (tier === UserHierarchyTier.ADMIN || tier === 'PROJECT_ADMIN') {
      return Object.values(SystemPermissionCode);
    }
    return [SystemPermissionCode.VIEW_SHARED_WORKFLOW];
  }

  private seedEnterpriseRoster(): void {
    const roster: ReadonlyArray<{
      userId: string;
      displayName: string;
      jobTitle: string;
      department: string;
      teamId: string;
      teamName: string;
      avatarBadge: string;
    }> = [
      {
        userId: 'user-admin-01',
        displayName: '王总管',
        jobTitle: '研发体系最高管理员 / PMO 总监',
        department: '企业研发效能与架构治理委员会',
        teamId: 'team-core-platform',
        teamName: '核心产品与协同研发 Team',
        avatarBadge: '👑 ADMIN',
      },
      {
        userId: 'user-pm-01',
        displayName: '陈工',
        jobTitle: '资深产品经理',
        department: 'B端核心业务产品部',
        teamId: 'team-core-platform',
        teamName: '核心产品与协同研发 Team',
        avatarBadge: '📋 PM',
      },
      {
        userId: 'user-pd-01',
        displayName: '林工',
        jobTitle: '主任体验与交互设计师',
        department: '企业级设计系统中心 (UED)',
        teamId: 'team-core-platform',
        teamName: '核心产品与协同研发 Team',
        avatarBadge: '🎨 PD',
      },
      {
        userId: 'user-tech-01',
        displayName: '赵工',
        jobTitle: '首席系统架构师',
        department: '平台架构与数据安全委员会',
        teamId: 'team-core-platform',
        teamName: '核心产品与协同研发 Team',
        avatarBadge: '🏛️ ARCH',
      },
      {
        userId: 'user-eng-01',
        displayName: '刘工',
        jobTitle: '高级核心研发工程师',
        department: '核心业务研发工程部',
        teamId: 'team-core-platform',
        teamName: '核心产品与协同研发 Team',
        avatarBadge: '💻 ENG',
      },
      {
        userId: 'user-qa-01',
        displayName: '孙工',
        jobTitle: '质量保证与自动化测试负责人',
        department: '质量工程与发布保障部',
        teamId: 'team-core-platform',
        teamName: '核心产品与协同研发 Team',
        avatarBadge: '🛡️ QA',
      },
      {
        userId: 'user-da-01',
        displayName: '周工',
        jobTitle: '资深数据分析师',
        department: '商业智能与数据科学部 (BI)',
        teamId: 'team-core-platform',
        teamName: '核心产品与协同研发 Team',
        avatarBadge: '📊 DA',
      },
      {
        userId: 'user-fin-pm-01',
        displayName: '林敏',
        jobTitle: '清分产品经理',
        department: '金融清分产品部',
        teamId: 'team-fintech',
        teamName: '金融清分与结算 Team',
        avatarBadge: '💳 FIN-PM',
      },
      {
        userId: 'user-fin-eng-01',
        displayName: '周航',
        jobTitle: '结算研发工程师',
        department: '金融结算工程部',
        teamId: 'team-fintech',
        teamName: '金融清分与结算 Team',
        avatarBadge: '🏦 FIN-ENG',
      },
    ];

    for (const user of roster) {
      const tier =
        user.userId === 'user-admin-01' ? UserHierarchyTier.ADMIN : UserHierarchyTier.MEMBER;
      this.users.set(
        user.userId,
        new EnterpriseUserAccount({
          ...user,
          tier,
          permissions: RbacGovernanceService.derivePermissionsForRole(tier),
        }),
      );
    }
  }

  public getAllUsers(): ReadonlyArray<EnterpriseUserAccount> {
    return Array.from(this.users.values()).filter((u) => !this.disabledUserIds.has(u.userId));
  }

  public upsertUserAccount(
    account: EnterpriseUserAccount,
    status: 'ACTIVE' | 'DISABLED' = 'ACTIVE',
  ): void {
    this.users.set(account.userId, account);
    if (status === 'DISABLED') {
      this.disabledUserIds.add(account.userId);
    } else {
      this.disabledUserIds.delete(account.userId);
    }
  }

  public setUserStatus(userId: string, status: 'ACTIVE' | 'DISABLED'): void {
    if (status === 'DISABLED') {
      this.disabledUserIds.add(userId);
    } else {
      this.disabledUserIds.delete(userId);
    }
  }

  public isUserActive(userId: string): boolean {
    return this.users.has(userId) && !this.disabledUserIds.has(userId);
  }

  /** 只读展示或未传 userId 时的默认投影；严禁用于写操作权限断言。 */
  public getUserOrDefault(userId?: string): EnterpriseUserAccount {
    if (userId && this.users.has(userId)) {
      return this.users.get(userId)!;
    }
    return this.users.get('user-admin-01')!;
  }

  public getUserOrThrow(userId: string): EnterpriseUserAccount {
    const user = this.users.get(userId);
    if (!user) {
      throw new Error(`未找到企业用户账号: ${userId}`);
    }
    return user;
  }

  public getUserStrict(userId: string): EnterpriseUserAccount {
    if (!userId || userId === 'UNAUTHENTICATED') {
      throw new Error('[RBAC 权限拦截] 未登录或会话无效，拒绝访问受控业务操作');
    }
    const user = this.users.get(userId);
    if (!user) {
      throw new Error(`[RBAC 权限拦截] 未知的企业用户账号: ${userId}`);
    }
    if (this.disabledUserIds.has(userId)) {
      throw new Error(`[RBAC 权限拦截] 企业用户账号 [${user.displayName}] 已停用，权限已即时吊销`);
    }
    return user;
  }

  public assertHasPermission(
    userId: string,
    permission: SystemPermissionCode,
  ): EnterpriseUserAccount {
    const user = this.getUserStrict(userId);
    if (!user.hasPermission(permission)) {
      throw new Error(
        `[RBAC 权限拦截] 当前用户 [${user.displayName} · ${user.jobTitle}] 缺少所需系统权限码 [${permission}]`,
      );
    }
    return user;
  }

  public isCrossStageRollbackAllowedForSpecialists(): boolean {
    return this.allowMemberCrossStageRollback;
  }

  public setAllowSpecialistCrossStageRollback(allowed: boolean): void {
    // 保留旧方法名，避免治理配置/持久化字段迁移时断裂；语义已是“成员是否可跨阶段回退”。
    this.allowMemberCrossStageRollback = allowed;
  }

  public getRequiredRolesForStage(stageId: WorkflowStageId): ReadonlyArray<string> {
    const customRoles = this.agentRegistry.getRequiredHumanRoles(String(stageId));
    if (customRoles !== null) {
      return customRoles;
    }
    const coreStages = new Set([
      'STAGE_0_INITIATION',
      'STAGE_1_PM',
      'STAGE_2_PD',
      'STAGE_3A_TECH_SPEC',
      'STAGE_3B_ENGINEER',
      'STAGE_4_QA',
      'STAGE_5_DA',
    ]);
    if (coreStages.has(String(stageId))) {
      return ['项目管理员', '该 Agent 的认领人'];
    }
    return ['项目管理员'];
  }

  public evaluateStageAccess(userId: string, stageId: WorkflowStageId): StageAccessEvaluation {
    const requiredRoles = this.getRequiredRolesForStage(stageId);
    if (!userId || userId === 'UNAUTHENTICATED' || !this.users.has(userId)) {
      return {
        stageId,
        canViewSharedArtifact: false,
        canApproveOrArbitrate: false,
        isDirectDomainOwner: false,
        isAdminOverride: false,
        requiredSpecialistRoles: requiredRoles,
        denialReason: `未知或未认证用户 [${userId || 'ANONYMOUS'}] 无权访问阶段 [${stageId}]`,
      };
    }
    const user = this.users.get(userId)!;
    if (this.disabledUserIds.has(userId)) {
      return {
        stageId,
        canViewSharedArtifact: false,
        canApproveOrArbitrate: false,
        isDirectDomainOwner: false,
        isAdminOverride: false,
        requiredSpecialistRoles: requiredRoles,
        denialReason: `当前用户 [${user.displayName}] 账号已停用，无权访问阶段 [${stageId}]`,
      };
    }
    const isAdmin = user.isAdmin();
    return {
      stageId,
      canViewSharedArtifact: true,
      // 普通成员的门禁参与权由项目级 Agent 认领叠加；用户层只给管理员。
      canApproveOrArbitrate: isAdmin,
      isDirectDomainOwner: false,
      isAdminOverride: isAdmin,
      requiredSpecialistRoles: requiredRoles,
      denialReason: isAdmin
        ? null
        : `当前用户 [${user.displayName}] 需先在该项目中认领对应 Agent，才能参与阶段 [${stageId}] 的门禁。`,
    };
  }

  public evaluateAllStagesForUser(userId: string): Readonly<Record<string, StageAccessEvaluation>> {
    const stages: ReadonlyArray<WorkflowStageId> = [
      WorkflowStageId.STAGE_1_PM,
      WorkflowStageId.STAGE_2_PD,
      WorkflowStageId.STAGE_3A_TECH_SPEC,
      WorkflowStageId.STAGE_3B_ENGINEER,
      WorkflowStageId.STAGE_4_QA,
      WorkflowStageId.STAGE_5_DA,
    ];
    const matrix: Record<string, StageAccessEvaluation> = {};
    for (const stageId of stages) {
      matrix[stageId] = this.evaluateStageAccess(userId, stageId);
    }
    return matrix;
  }

  public assertCanApproveStageGate(
    userId: string,
    stageId: WorkflowStageId,
  ): {
    readonly user: EnterpriseUserAccount;
    readonly evaluation: StageAccessEvaluation;
    readonly formattedActorLabel: string;
  } {
    const user = this.getUserStrict(userId);
    const evaluation = this.evaluateStageAccess(user.userId, stageId);
    if (!evaluation.canApproveOrArbitrate) {
      throw new Error(`[RBAC 权限拦截] ${evaluation.denialReason ?? '当前用户无权签核该阶段门禁'}`);
    }
    return {
      user,
      evaluation,
      formattedActorLabel: `${user.displayName} (${user.jobTitle} · 管理员签核)`,
    };
  }

  public assertIsProjectAdmin(userId: string): EnterpriseUserAccount {
    const user = this.getUserStrict(userId);
    if (!user.isAdmin()) {
      throw new Error(
        `[RBAC 最高权限拦截] 仅管理员可修改项目全局工作流治理配置，当前用户为 [${user.displayName} · ${user.jobTitle}]`,
      );
    }
    return user;
  }

  /** 兼容旧调用名 */
  public assertIsAdmin(userId: string): EnterpriseUserAccount {
    return this.assertIsProjectAdmin(userId);
  }

  public assertCanInvokeRollback(
    userId: string,
    _targetStageId: WorkflowStageId,
  ): EnterpriseUserAccount {
    const user = this.getUserStrict(userId);
    if (user.isAdmin()) {
      return user;
    }
    if (!user.hasPermission(SystemPermissionCode.INVOKE_SUPERVISOR_ROLLBACK)) {
      throw new Error(
        `[RBAC 权限拦截] 当前用户 [${user.displayName}] 无权调度总管 Agent 执行 DAG 分叉回退`,
      );
    }
    return user;
  }
}
