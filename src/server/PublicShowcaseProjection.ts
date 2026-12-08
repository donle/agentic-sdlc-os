/**
 * @file PublicShowcaseProjection.ts
 * @description 未登录落地页的公开演示投影（白名单）。
 *
 * 背景：`/api/public/showcase` 在会话守卫之前放行，绝不能把
 * `buildWorkbenchDashboardState()` 的完整对象直接返回给匿名访客——
 * 其中包含全员花名册、所有 Team 的项目、评论、拍板记录、对话与完整交付物。
 *
 * 本模块只保留「演示舞台 + 当前环节交付物 + 源码/设计预览」所需的最小字段，
 * 并额外剔除 worktree 路径、测试命令输出等可能暴露部署细节的内容。
 */

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asArray(value: unknown): ReadonlyArray<unknown> {
  return Array.isArray(value) ? value : [];
}

function str(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

function num(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function bool(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function stringArray(value: unknown): string[] {
  return asArray(value)
    .filter((item): item is string => typeof item === 'string')
    .map((item) => item);
}

function projectSnapshot(raw: unknown): Record<string, unknown> | null {
  const snapshot = asRecord(raw);
  if (!snapshot) {
    return null;
  }
  return {
    snapshotId: str(snapshot.snapshotId),
    runId: str(snapshot.runId),
    branchId: str(snapshot.branchId),
    stageId: str(snapshot.stageId),
    agentRole: str(snapshot.agentRole),
    modelUsed: str(snapshot.modelUsed),
    state: str(snapshot.state),
    riskScore: num(snapshot.riskScore),
    riskLevel: str(snapshot.riskLevel),
    riskReasons: stringArray(snapshot.riskReasons),
    gateAction: str(snapshot.gateAction),
    scopeDiff: asRecord(snapshot.scopeDiff) ?? {
      hasUnauthorizedScopeReduction: false,
      droppedRequirementIds: [],
    },
    cacheHit: bool(snapshot.cacheHit),
    retryCount: num(snapshot.retryCount),
    tokensConsumed: num(snapshot.tokensConsumed),
    artifactSummary: str(snapshot.artifactSummary),
    structuredSummary: asRecord(snapshot.structuredSummary) ?? undefined,
    artifactType: str(snapshot.artifactType),
    artifactDetails: asRecord(snapshot.artifactDetails) ?? {},
    createdAtIso: str(snapshot.createdAtIso),
  };
}

function projectCoordinationNode(raw: unknown): Record<string, unknown> | null {
  const node = asRecord(raw);
  if (!node) {
    return null;
  }
  return {
    nodeId: str(node.nodeId),
    sequence: num(node.sequence),
    runId: str(node.runId),
    branchId: str(node.branchId),
    stageId: str(node.stageId),
    kind: str(node.kind),
    fromRole: str(node.fromRole),
    toRole: str(node.toRole),
    headline: str(node.headline),
    detail: str(node.detail),
    conflictPoint: typeof node.conflictPoint === 'string' ? node.conflictPoint : undefined,
    optionALabel: typeof node.optionALabel === 'string' ? node.optionALabel : undefined,
    optionBLabel: typeof node.optionBLabel === 'string' ? node.optionBLabel : undefined,
    chosenOptionTitle:
      typeof node.chosenOptionTitle === 'string' ? node.chosenOptionTitle : undefined,
    deliverableLabel: str(node.deliverableLabel),
    status: str(node.status),
    timestampIso: str(node.timestampIso),
  };
}

/**
 * 把完整 DashboardState 投影成匿名演示可用的最小对象。
 * 返回 `null` 表示没有可展示的演示运行。
 */
export function projectPublicShowcaseDashboard(raw: unknown): Record<string, unknown> | null {
  const state = asRecord(raw);
  const run = asRecord(state?.run);
  if (!state || !run) {
    return null;
  }

  const snapshots = asArray(run.snapshots)
    .map(projectSnapshot)
    .filter((item): item is Record<string, unknown> => item !== null);

  const projectedRun: Record<string, unknown> = {
    runId: str(run.runId),
    title: str(run.title),
    summary: str(run.summary),
    initiatorActor: str(run.initiatorActor),
    teamId: typeof run.teamId === 'string' ? run.teamId : undefined,
    teamName: typeof run.teamName === 'string' ? run.teamName : undefined,
    workflowTemplateId:
      typeof run.workflowTemplateId === 'string' ? run.workflowTemplateId : undefined,
    status: str(run.status),
    activeBranchId: str(run.activeBranchId),
    branches: stringArray(run.branches),
    currentStageId: typeof run.currentStageId === 'string' ? run.currentStageId : null,
    currentStageIndex: num(run.currentStageIndex),
    coreRequirementIds: stringArray(run.coreRequirementIds),
    requirementDescriptions: asRecord(run.requirementDescriptions) ?? {},
    involvesDatabaseMigration: bool(run.involvesDatabaseMigration),
    involvesPermissionOrPayment: bool(run.involvesPermissionOrPayment),
    snapshots,
  };

  const notifications = asArray(state.notifications)
    .map((rawNotification): Record<string, unknown> | null => {
      const notification = asRecord(rawNotification);
      if (!notification) {
        return null;
      }
      return {
        notificationId: str(notification.notificationId),
        runId: str(notification.runId),
        stageId: str(notification.stageId),
        category: str(notification.category),
        requiresHumanAction: bool(notification.requiresHumanAction, false),
        resolved: bool(notification.resolved, false),
      };
    })
    .filter((item): item is Record<string, unknown> => item !== null);

  const coordinationNodes = asArray(state.pmCoordinationNodes)
    .map(projectCoordinationNode)
    .filter((item): item is Record<string, unknown> => item !== null);

  const sandbox = asRecord(state.sandboxWorkspaceSummary);
  const generatedFiles = asArray(sandbox?.generatedFiles)
    .map((rawFile): Record<string, unknown> | null => {
      const file = asRecord(rawFile);
      if (!file) {
        return null;
      }
      return {
        relativePath: str(file.relativePath),
        sizeBytes: num(file.sizeBytes),
        previewSnippet: str(file.previewSnippet),
      };
    })
    .filter((item): item is Record<string, unknown> => item !== null);

  return {
    hasActiveRun: true,
    stagePipelineOrder: stringArray(state.stagePipelineOrder),
    run: projectedRun,
    notifications,
    pmCoordinationNodes: coordinationNodes,
    sandboxWorkspaceSummary: {
      activeWorktreeBranch: str(sandbox?.activeWorktreeBranch),
      generatedFiles,
    },
  };
}
