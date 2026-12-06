/**
 * @file DagWorkflowStateEngine.ts
 * @description 状态模式与备忘录模式 (State & Memento Pattern) 实现的 DAG 有向无环图工作流状态机引擎。
 *
 * 核心能力：
 * 1. 管理从 `STAGE_1_PM` 到 `STAGE_5_DA` 的有序阶段流转；
 * 2. 维护每个分支（`branch-main`, `branch-v2`, ...）的不可变快照链 (`StageSnapshotMemento`)；
 * 3. 实现无脏数据污染的 **Fork 分叉回退 (`forkBranchFromStage`)**：
 *    当用户通过总管 Agent 要求回退到某一历史阶段重做时，绝不覆盖或删除已有历史，
 *    而是将原分支上目标阶段及下游快照全部标记为 `SUPERSEDED（已废弃）`，
 *    同时从目标阶段的上游父节点分叉出新分支，继承上游已批准的干净上下文重新执行。
 */

import { type IDomainArtifactContract, ProjectProposalContract } from '../domain/contracts.ts';
import { SnapshotLifecycleState, WorkflowStageId } from '../domain/enums.ts';
import { resolveTeamMeta } from '../domain/rbac.ts';
import { StageSnapshotMemento } from '../domain/models.ts';
import type { ScenarioHints } from '../domain/scenario.ts';
import {
  DEFAULT_WORKFLOW_TOKEN_BUDGET,
  getDirectUpstreamNodeIds,
  getDownstreamClosure,
  resolveDefaultTokenBudgetLimit,
  type WorkflowBlueprint,
} from '../domain/workflowBlueprint.ts';

export type DagNodeExecutionStatus =
  'PENDING' | 'RUNNING' | 'PENDING_HUMAN_GATE' | 'COMPLETED' | 'SUPERSEDED';

export const STANDARD_STAGE_PIPELINE: ReadonlyArray<WorkflowStageId> = [
  WorkflowStageId.STAGE_1_PM,
  WorkflowStageId.STAGE_2_PD,
  WorkflowStageId.STAGE_3A_TECH_SPEC,
  WorkflowStageId.STAGE_3B_ENGINEER,
  WorkflowStageId.STAGE_4_QA,
  WorkflowStageId.STAGE_5_DA,
];

export type WorkflowRunStatus =
  'RUNNING' | 'PAUSED_AT_HUMAN_GATE' | 'COMPLETED' | 'ABORTED' | 'ABORTED_TOKEN_BUDGET';

export class WorkflowRunState {
  public readonly runId: string;
  public readonly proposal: ProjectProposalContract;
  public readonly initiatorActor: string;
  public readonly createdByUserId?: string;
  public readonly teamId: string;
  public readonly teamName: string;
  public readonly workflowTemplateId: string;
  public readonly createdAtIso: string;
  /** 演示/测试场景开关（运行元数据，见 domain/scenario.ts，不属于提案契约） */
  public readonly scenarioHints: ScenarioHints;
  /** Phase 4：可选固化的自定义工作流蓝图快照（非 null 时启用真 DAG 调度、动态裂变与运行期重规划） */
  private blueprintSnapshot: WorkflowBlueprint | null;
  private readonly nodeStates = new Map<string, DagNodeExecutionStatus>();
  private stagePipeline: WorkflowStageId[];
  private activeBranchId: string;
  private branchCounter: number;
  private currentStageIndex: number;
  private runStatus: WorkflowRunStatus;
  private pendingRollbackDirective: string | null;
  private tokenBudget: number;
  private tokensUsedTotal = 0;
  private readonly allSnapshots: StageSnapshotMemento[];
  private readonly branchHistory: string[];

  public constructor(params: {
    runId: string;
    proposal: ProjectProposalContract;
    initiatorActor: string;
    createdByUserId?: string;
    teamId?: string;
    teamName?: string;
    stagePipeline?: ReadonlyArray<WorkflowStageId>;
    workflowTemplateId?: string;
    blueprintSnapshot?: WorkflowBlueprint | null;
    createdAtIso?: string;
    scenarioHints?: ScenarioHints;
    tokenBudget?: number;
  }) {
    this.runId = params.runId;
    this.proposal = params.proposal;
    this.initiatorActor = params.initiatorActor;
    this.createdByUserId = params.createdByUserId;
    const team = resolveTeamMeta(params.teamId, params.teamName);
    this.teamId = team.teamId;
    this.teamName = team.teamName;
    this.blueprintSnapshot = params.blueprintSnapshot ?? null;
    this.workflowTemplateId =
      params.workflowTemplateId ??
      params.blueprintSnapshot?.blueprintId ??
      'enterprise_standard_sdlc_v1';
    this.createdAtIso = params.createdAtIso ?? new Date().toISOString();
    this.scenarioHints = params.scenarioHints ?? {};
    this.tokenBudget =
      typeof params.tokenBudget === 'number' && Number.isFinite(params.tokenBudget)
        ? Math.floor(params.tokenBudget)
        : resolveDefaultTokenBudgetLimit(DEFAULT_WORKFLOW_TOKEN_BUDGET);
    this.stagePipeline = params.stagePipeline
      ? [...params.stagePipeline]
      : params.blueprintSnapshot
        ? params.blueprintSnapshot.nodes.map((n) => n.nodeId as WorkflowStageId)
        : [...STANDARD_STAGE_PIPELINE];
    if (this.blueprintSnapshot) {
      for (const node of this.blueprintSnapshot.nodes) {
        this.nodeStates.set(node.nodeId, 'PENDING');
      }
    }
    this.activeBranchId = 'branch-v1-main';
    this.branchCounter = 1;
    this.currentStageIndex = 0;
    this.runStatus = 'RUNNING';
    this.pendingRollbackDirective = null;
    this.allSnapshots = [];
    this.branchHistory = [this.activeBranchId];
  }

  public getStagePipeline(): ReadonlyArray<WorkflowStageId> {
    return [...this.stagePipeline];
  }

  public getBlueprintSnapshot(): WorkflowBlueprint | null {
    return this.blueprintSnapshot;
  }

  public getNodeStatus(nodeId: string): DagNodeExecutionStatus {
    return this.nodeStates.get(nodeId) ?? 'PENDING';
  }

  public setNodeStatus(nodeId: string, status: DagNodeExecutionStatus): void {
    this.nodeStates.set(nodeId, status);
  }

  public getNodeStatesRecord(): Record<string, DagNodeExecutionStatus> {
    const out: Record<string, DagNodeExecutionStatus> = {};
    for (const [k, v] of this.nodeStates.entries()) {
      out[k] = v;
    }
    return out;
  }

  /**
   * Phase 4 真 DAG 调度：返回所有前置依赖节点均已 COMPLETED 的待执行节点（支持同层并行扇出）
   */
  public getReadyNodeIds(): ReadonlyArray<string> {
    if (!this.blueprintSnapshot) {
      const curr = this.getCurrentStageId();
      return curr ? [curr] : [];
    }
    const ready: string[] = [];
    for (const node of this.blueprintSnapshot.nodes) {
      if ((this.nodeStates.get(node.nodeId) ?? 'PENDING') !== 'PENDING') {
        continue;
      }
      const upstreamIds = getDirectUpstreamNodeIds(this.blueprintSnapshot, node.nodeId);
      const allUpstreamDone = upstreamIds.every((uid) => this.nodeStates.get(uid) === 'COMPLETED');
      if (allUpstreamDone) {
        ready.push(node.nodeId);
      }
    }
    return ready;
  }

  public areAllBlueprintNodesCompleted(): boolean {
    if (!this.blueprintSnapshot) {
      return this.currentStageIndex >= this.stagePipeline.length;
    }
    return this.blueprintSnapshot.nodes.every((n) => this.nodeStates.get(n.nodeId) === 'COMPLETED');
  }

  public hasAnyPendingGateNode(): boolean {
    if (!this.blueprintSnapshot) {
      return this.runStatus === 'PAUSED_AT_HUMAN_GATE';
    }
    return this.blueprintSnapshot.nodes.some(
      (n) => this.nodeStates.get(n.nodeId) === 'PENDING_HUMAN_GATE',
    );
  }

  /**
   * 自我编排 — 运行期动态 Map-Reduce 扇出裂变：
   * 当父节点产出 subtasks 数组且配置了 `fanOutConfig` 时，动态创建并行子节点并汇入 `joinIntoNodeId`。
   */
  public expandDynamicFanOut(params: {
    parentNodeId: string;
    items: ReadonlyArray<unknown>;
  }): ReadonlyArray<string> {
    if (!this.blueprintSnapshot) {
      return [];
    }
    const parentNode = this.blueprintSnapshot.nodes.find((n) => n.nodeId === params.parentNodeId);
    const cfg = parentNode?.fanOutConfig;
    if (!parentNode || !cfg || params.items.length === 0) {
      return [];
    }
    const maxItems = Math.max(1, Math.min(cfg.maxFanOut ?? 8, params.items.length));
    const existingIds = new Set(this.blueprintSnapshot.nodes.map((n) => n.nodeId));
    const spawnedIds: string[] = [];
    const nextNodes = [...this.blueprintSnapshot.nodes];
    const nextEdges = [...this.blueprintSnapshot.edges];

    // 若原本存在 parent -> join 直连依赖边，移除之，改为 parent -> spawned_i -> join
    const filteredEdges = nextEdges.filter(
      (e) =>
        !(
          (e.kind === 'SEQUENCE' || e.kind === 'DELEGATE') &&
          e.fromNodeId === params.parentNodeId &&
          e.toNodeId === cfg.joinIntoNodeId
        ),
    );

    for (let i = 0; i < maxItems; i += 1) {
      const childId = `${params.parentNodeId}__SUB_${i + 1}`;
      if (existingIds.has(childId)) {
        continue;
      }
      const rawItem = params.items[i];
      const itemLabel =
        typeof rawItem === 'string'
          ? rawItem
          : rawItem && typeof rawItem === 'object'
            ? String(
                (rawItem as Record<string, unknown>).title ??
                  (rawItem as Record<string, unknown>).name ??
                  JSON.stringify(rawItem).slice(0, 80),
              )
            : String(rawItem);

      nextNodes.push({
        nodeId: childId,
        slotName: `${cfg.childSlotNamePrefix} #${i + 1}: ${itemLabel.slice(0, 24)}`,
        responsibilityPrompt: `${cfg.childResponsibilityPrompt}\n【动态分派子任务 #${i + 1}】：${typeof rawItem === 'string' ? rawItem : JSON.stringify(rawItem)}`,
        boundAgentId: cfg.childBoundAgentId,
        gatePolicy: {
          mode: 'RISK_BASED',
          lowRiskAction: 'AUTO_PASS_WITH_AUDIT',
          highRiskAction: 'BLOCK_FOR_HUMAN',
          ownerRole: parentNode.gatePolicy.ownerRole,
        },
      });
      filteredEdges.push({
        edgeId: `fanout_delegate_${childId}`,
        fromNodeId: params.parentNodeId,
        toNodeId: childId,
        kind: 'DELEGATE',
      });
      filteredEdges.push({
        edgeId: `fanout_join_${childId}`,
        fromNodeId: childId,
        toNodeId: cfg.joinIntoNodeId,
        kind: 'SEQUENCE',
      });
      this.nodeStates.set(childId, 'PENDING');
      this.stagePipeline.push(childId as WorkflowStageId);
      spawnedIds.push(childId);
    }

    if (spawnedIds.length > 0) {
      this.blueprintSnapshot = {
        ...this.blueprintSnapshot,
        version: this.blueprintSnapshot.version + 1,
        nodes: nextNodes,
        edges: filteredEdges,
        updatedAtIso: new Date().toISOString(),
      };
    }
    return spawnedIds;
  }

  /**
   * 自我编排 — 运行期动态重规划（在指定节点前动态插入新岗位槽位，重连依赖边）
   */
  public replanInsertNodeBefore(params: {
    beforeNodeId: string;
    newNode: import('../domain/workflowBlueprint.ts').WorkflowSlotNode;
  }): WorkflowBlueprint {
    if (!this.blueprintSnapshot) {
      throw new Error('仅自定义蓝图运行支持运行期动态重规划插槽');
    }
    const targetExists = this.blueprintSnapshot.nodes.some((n) => n.nodeId === params.beforeNodeId);
    if (!targetExists) {
      throw new Error(`重规划目标节点 [${params.beforeNodeId}] 不存在`);
    }
    if (this.blueprintSnapshot.nodes.some((n) => n.nodeId === params.newNode.nodeId)) {
      throw new Error(`重规划新节点 [${params.newNode.nodeId}] 已存在`);
    }

    const updatedEdges = this.blueprintSnapshot.edges.map((e) => {
      if ((e.kind === 'SEQUENCE' || e.kind === 'DELEGATE') && e.toNodeId === params.beforeNodeId) {
        return { ...e, toNodeId: params.newNode.nodeId };
      }
      return e;
    });
    updatedEdges.push({
      edgeId: `replan_edge_${params.newNode.nodeId}_to_${params.beforeNodeId}`,
      fromNodeId: params.newNode.nodeId,
      toNodeId: params.beforeNodeId,
      kind: 'SEQUENCE',
    });

    const nextNodes = [...this.blueprintSnapshot.nodes, params.newNode];
    this.nodeStates.set(params.newNode.nodeId, 'PENDING');
    const idx = this.stagePipeline.indexOf(params.beforeNodeId as WorkflowStageId);
    if (idx >= 0) {
      this.stagePipeline.splice(idx, 0, params.newNode.nodeId as WorkflowStageId);
    } else {
      this.stagePipeline.push(params.newNode.nodeId as WorkflowStageId);
    }
    this.blueprintSnapshot = {
      ...this.blueprintSnapshot,
      version: this.blueprintSnapshot.version + 1,
      nodes: nextNodes,
      edges: updatedEdges,
      updatedAtIso: new Date().toISOString(),
    };
    return this.blueprintSnapshot;
  }

  public getActiveBranchId(): string {
    return this.activeBranchId;
  }

  public getBranchCounter(): number {
    return this.branchCounter;
  }

  public getBranches(): ReadonlyArray<string> {
    return [...this.branchHistory];
  }

  public getCurrentStageId(): WorkflowStageId | null {
    if (this.blueprintSnapshot) {
      const pendingGate = this.blueprintSnapshot.nodes.find(
        (n) => this.nodeStates.get(n.nodeId) === 'PENDING_HUMAN_GATE',
      );
      if (pendingGate) {
        return pendingGate.nodeId as WorkflowStageId;
      }
      const ready = this.getReadyNodeIds();
      if (ready.length > 0) {
        return ready[0] as WorkflowStageId;
      }
      return null;
    }
    if (this.currentStageIndex >= this.stagePipeline.length) {
      return null;
    }
    return this.stagePipeline[this.currentStageIndex];
  }

  public getCurrentStageIndex(): number {
    return this.currentStageIndex;
  }

  public getStatus(): WorkflowRunStatus {
    return this.runStatus;
  }

  public setStatus(status: WorkflowRunStatus): void {
    this.runStatus = status;
  }

  public consumePendingRollbackDirective(): string | null {
    const directive = this.pendingRollbackDirective;
    this.pendingRollbackDirective = null;
    return directive;
  }

  /** B3：累计本 run 的真实 Token 消耗（供预算守卫与持久化） */
  public recordTokenUsage(delta: number): void {
    if (delta > 0) {
      this.tokensUsedTotal += delta;
    }
  }

  /** D1：从持久化快照恢复私有字段（仅 StateReconstructor 调用） */
  public restoreInternals(params: {
    activeBranchId: string;
    currentStageIndex: number;
    branchCounter: number;
    branchHistory: string[];
    tokensUsedTotal: number;
    status: string;
    autoRepairCounts?: Record<string, number>;
  }): void {
    this.activeBranchId = params.activeBranchId;
    this.currentStageIndex = params.currentStageIndex;
    this.branchCounter = params.branchCounter;
    this.branchHistory.length = 0;
    for (const b of params.branchHistory) {
      this.branchHistory.push(b);
    }
    this.tokensUsedTotal = params.tokensUsedTotal;
    this.runStatus = params.status as WorkflowRunStatus;
    this.autoRepairCounts.clear();
    if (params.autoRepairCounts) {
      for (const [key, count] of Object.entries(params.autoRepairCounts)) {
        if (typeof count === 'number' && Number.isFinite(count) && count >= 0) {
          this.autoRepairCounts.set(key, Math.floor(count));
        }
      }
    }
  }

  public getTokensUsedTotal(): number {
    return this.tokensUsedTotal;
  }

  public getTokenBudget(): number {
    return this.tokenBudget;
  }

  /** AUDIT-10：追加当前运行的 Token 预算上限（供预算熔断恢复 RETRY_STAGE 使用） */
  public increaseTokenBudget(extraTokens: number): number {
    if (Number.isFinite(extraTokens) && extraTokens > 0) {
      this.tokenBudget += Math.floor(extraTokens);
    }
    return this.tokenBudget;
  }

  /** B2：每类自动修复闭环的已尝试次数（防死循环；key 如 QA_TO_ENG） */
  private readonly autoRepairCounts = new Map<string, number>();

  public getAutoRepairCountsRecord(): Record<string, number> {
    const record: Record<string, number> = {};
    for (const [key, count] of this.autoRepairCounts.entries()) {
      record[key] = count;
    }
    return record;
  }

  public recordAutoRepair(key: string): number {
    const next = (this.autoRepairCounts.get(key) ?? 0) + 1;
    this.autoRepairCounts.set(key, next);
    return next;
  }

  public getAutoRepairCount(key: string): number {
    return this.autoRepairCounts.get(key) ?? 0;
  }

  public advanceToNextStage(): void {
    this.currentStageIndex += 1;
    if (this.currentStageIndex >= this.stagePipeline.length) {
      this.runStatus = 'COMPLETED';
    } else {
      this.runStatus = 'RUNNING';
    }
  }

  public appendSnapshot(snapshot: StageSnapshotMemento): void {
    this.allSnapshots.push(snapshot);
  }

  public getAllSnapshots(): ReadonlyArray<StageSnapshotMemento> {
    return [...this.allSnapshots];
  }

  public getActiveBranchSnapshots(): ReadonlyArray<StageSnapshotMemento> {
    return this.allSnapshots.filter(
      (s) =>
        s.branchId === this.activeBranchId && s.getState() !== SnapshotLifecycleState.SUPERSEDED,
    );
  }

  public findSnapshotById(snapshotId: string): StageSnapshotMemento | undefined {
    return this.allSnapshots.find((s) => s.snapshotId === snapshotId);
  }

  public getLatestSnapshotOnActiveBranch(): StageSnapshotMemento | null {
    const activeSnaps = this.getActiveBranchSnapshots();
    return activeSnaps.length > 0 ? activeSnaps[activeSnaps.length - 1] : null;
  }

  /**
   * 获取当前活跃分支上所有已批准的上游阶段交付物契约字典
   */
  public getApprovedUpstreamArtifactsMap(): Map<WorkflowStageId, IDomainArtifactContract> {
    const map = new Map<WorkflowStageId, IDomainArtifactContract>();
    for (const snap of this.getActiveBranchSnapshots()) {
      const state = snap.getState();
      if (
        state === SnapshotLifecycleState.APPROVED ||
        state === SnapshotLifecycleState.AUTO_APPROVED_LOW_RISK
      ) {
        map.set(snap.stageId, snap.artifact);
      }
    }
    return map;
  }

  /**
   * 【核心 DAG 分叉回退算法】
   * 回退到指定的 `targetStageId`：
   * 1. 将当前活跃分支上从 `targetStageId` 开始及其下游的所有快照标记为 `SUPERSEDED`；
   * 2. 创建新的分支号（如 `branch-v2-from-STAGE_2_PD`）；
   * 3. 将 `targetStageId` 之前的上游已批准快照克隆挂载到新分支下，保证上游上下文连续；
   * 4. 将执行指针重置回 `targetStageId`，并挂载人类给总管 Agent 的修正指令。
   */
  public forkAndRollbackToStage(
    targetStageId: WorkflowStageId,
    humanDirective: string,
  ): {
    previousBranchId: string;
    newBranchId: string;
    supersededSnapshotIds: string[];
    forkedFromParentSnapshotId: string | null;
  } {
    const targetIndex = this.stagePipeline.indexOf(targetStageId);
    if (targetIndex === -1) {
      throw new Error(`非法回退阶段标识：${targetStageId}`);
    }

    const previousBranchId = this.activeBranchId;
    const currentBranchSnaps = this.allSnapshots.filter((s) => s.branchId === previousBranchId);

    const supersededSnapshotIds: string[] = [];
    const upstreamApprovedToCarryOver: StageSnapshotMemento[] = [];
    const affectedNodes = this.blueprintSnapshot
      ? getDownstreamClosure(this.blueprintSnapshot, String(targetStageId))
      : null;

    for (const snap of currentBranchSnaps) {
      const snapStageIndex = this.stagePipeline.indexOf(snap.stageId);
      const isAffected = affectedNodes
        ? affectedNodes.has(String(snap.stageId))
        : snapStageIndex >= targetIndex;
      if (isAffected) {
        if (snap.getState() !== SnapshotLifecycleState.SUPERSEDED) {
          snap.transitionState(SnapshotLifecycleState.SUPERSEDED);
          supersededSnapshotIds.push(snap.snapshotId);
        }
      } else if (
        snap.getState() === SnapshotLifecycleState.APPROVED ||
        snap.getState() === SnapshotLifecycleState.AUTO_APPROVED_LOW_RISK
      ) {
        upstreamApprovedToCarryOver.push(snap);
      }
    }

    if (this.blueprintSnapshot && affectedNodes) {
      for (const nodeId of affectedNodes) {
        this.nodeStates.set(nodeId, 'PENDING');
      }
    }

    this.branchCounter += 1;
    const newBranchId = `branch-v${this.branchCounter}-rollback-${targetStageId}`;
    this.activeBranchId = newBranchId;
    this.branchHistory.push(newBranchId);

    // 将目标阶段之前的干净上游快照挂载到新分支，构建完整 DAG 拓扑链
    let lastParentId: string | null = null;
    for (const upstreamSnap of upstreamApprovedToCarryOver) {
      const inheritedModel = upstreamSnap.modelUsed.endsWith(' (Inherited-Snapshot)')
        ? upstreamSnap.modelUsed
        : `${upstreamSnap.modelUsed} (Inherited-Snapshot)`;
      const inheritedSnap: StageSnapshotMemento = new StageSnapshotMemento({
        snapshotId: `${upstreamSnap.snapshotId}-fork-v${this.branchCounter}`,
        runId: this.runId,
        parentSnapshotId: lastParentId,
        branchId: newBranchId,
        stageId: upstreamSnap.stageId,
        agentRole: upstreamSnap.agentRole,
        modelUsed: inheritedModel,
        artifact: upstreamSnap.artifact,
        riskScore: upstreamSnap.riskScore,
        riskLevel: upstreamSnap.riskLevel,
        riskReasons: upstreamSnap.riskReasons,
        gateAction: upstreamSnap.gateAction,
        scopeDiffReport: upstreamSnap.scopeDiffReport,
        cacheHit: true,
        retryCount: 0,
        tokensConsumed: 0,
        dialogueTurns: upstreamSnap.dialogueTurns,
        initialState: upstreamSnap.getState(),
      });
      this.allSnapshots.push(inheritedSnap);
      lastParentId = inheritedSnap.snapshotId;
    }

    this.currentStageIndex = targetIndex;
    this.pendingRollbackDirective = humanDirective;
    this.runStatus = 'RUNNING';

    return {
      previousBranchId,
      newBranchId,
      supersededSnapshotIds,
      forkedFromParentSnapshotId: lastParentId,
    };
  }
}

export class DagWorkflowStateEngine {
  private readonly runs: Map<string, WorkflowRunState>;

  public constructor() {
    this.runs = new Map<string, WorkflowRunState>();
  }

  public createRun(params: {
    runId: string;
    proposal: ProjectProposalContract;
    initiatorActor: string;
    createdByUserId?: string;
    teamId?: string;
    teamName?: string;
    stagePipeline?: ReadonlyArray<WorkflowStageId>;
    workflowTemplateId?: string;
    blueprintSnapshot?: WorkflowBlueprint | null;
    scenarioHints?: ScenarioHints;
    tokenBudget?: number;
  }): WorkflowRunState {
    const runState = new WorkflowRunState(params);
    this.runs.set(runState.runId, runState);
    return runState;
  }

  public getRunOrThrow(runId: string): WorkflowRunState {
    const run = this.runs.get(runId);
    if (!run) {
      throw new Error(`未找到工作流运行实例 [${runId}]`);
    }
    return run;
  }

  public getAllRuns(): ReadonlyArray<WorkflowRunState> {
    return Array.from(this.runs.values());
  }
}
