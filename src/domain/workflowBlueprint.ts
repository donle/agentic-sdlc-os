/**
 * @file workflowBlueprint.ts
 * @description 工作流蓝图（WorkflowBlueprint）与模块化槽位装配（WorkflowBinding）领域模型。
 *
 * 核心设计：
 * 1. 先定义整个工作流拓扑（哪些岗位槽位、分别叫什么、谁给谁分工、谁和谁协商、不通过打回给谁），
 *    允许每个槽位 `boundAgentId: null` 先留空保存为草稿（DRAFT）；
 * 2. 再为各个槽位逐一绑定训练成熟的 `AgentProfile`（WorkflowBinding）；
 * 3. 启动运行前校验 DAG 无环且无未填充空位（`requireFullyBound: true`）。
 */

import type { DslGuardrailsConfig, DslStageGatePolicy } from '../engine/WorkflowDslLoader.ts';

/** 标准/通用多阶段长程任务默认 Token 预算（150 万 tokens） */
export const DEFAULT_WORKFLOW_TOKEN_BUDGET = 1_500_000;

/** 复杂编码/全栈/元架构等超长程工作流默认 Token 预算（300 万 tokens） */
export const DEFAULT_LONG_HORIZON_TOKEN_BUDGET = 3_000_000;

/**
 * 解析默认 Token 预算上限（支持环境变量 `DEFAULT_TOKEN_BUDGET_LIMIT=0` 表示不限制，或 >=1000 的整数）。
 */
export function resolveDefaultTokenBudgetLimit(fallback = DEFAULT_WORKFLOW_TOKEN_BUDGET): number {
  const raw = (process.env.DEFAULT_TOKEN_BUDGET_LIMIT ?? '').trim();
  if (!raw) {
    return fallback;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  if (parsed === 0) {
    return 0;
  }
  return parsed >= 1000 ? Math.floor(parsed) : fallback;
}

export type WorkflowEdgeKind = 'SEQUENCE' | 'DELEGATE' | 'NEGOTIATE' | 'LOOP_BACK';
export type WorkflowBlueprintStatus = 'DRAFT' | 'READY';

export interface DynamicFanOutConfig {
  /** 从当前节点产物 payload 中读取子任务数组的字段名（如 'subtasks'） */
  readonly itemsField: string;
  readonly childSlotNamePrefix: string;
  readonly childResponsibilityPrompt: string;
  readonly childBoundAgentId: string;
  /** 动态生成的全部并行子节点完成后自动汇入的下游节点 ID */
  readonly joinIntoNodeId: string;
  readonly maxFanOut?: number;
}

export interface WorkflowSlotNode {
  readonly nodeId: string;
  /** 岗位自定义名称（如 "法务合规初审" / "统筹 PM"） */
  readonly slotName: string;
  /** 该岗位应该做什么（任务说明） */
  readonly responsibilityPrompt: string;
  /** 绑定的独立 Agent ID；为 null 表示“留空待装配” */
  readonly boundAgentId: string | null;
  /** 槽位期望的能力标签提示（用于装配时推荐 Agent） */
  readonly requiredCapabilities?: ReadonlyArray<string>;
  /** 可选覆盖输出 JSON Schema */
  readonly outputSchemaOverride?: Record<string, unknown>;
  /** 传递给下游的产物关键字段清单（供 UpstreamCompressor 通用提取） */
  readonly digestFields?: ReadonlyArray<string>;
  /** 交卷前 StopHook 强制要求已调用的验证工具 */
  readonly requiredVerificationTools?: ReadonlyArray<string>;
  /** 可选：运行期动态 Map-Reduce 扇出配置（节点产出 subtasks 数组时动态裂变并行子槽位） */
  readonly fanOutConfig?: DynamicFanOutConfig;
  readonly gatePolicy: DslStageGatePolicy;
  readonly requiredHumanRoles?: ReadonlyArray<string>;
  /** 前端画布坐标（可选，百分比 0-100） */
  readonly layout?: { readonly x: number; readonly y: number };
}

export interface WorkflowEdge {
  readonly edgeId: string;
  readonly fromNodeId: string;
  readonly toNodeId: string;
  readonly kind: WorkflowEdgeKind;
  /** 条件表达式（如 'artifact.passed == false' / 'artifact.challengeNote != null'） */
  readonly conditionExpr?: string;
  /** LOOP_BACK 边允许的最大自动打回轮次 */
  readonly maxLoops?: number;
  /** NEGOTIATE 协商主题 */
  readonly topic?: string;
}

export interface WorkflowBlueprint {
  readonly blueprintId: string;
  readonly name: string;
  readonly description: string;
  readonly version: number;
  readonly status: WorkflowBlueprintStatus;
  readonly isBuiltinTemplate?: boolean;
  readonly guardrails: DslGuardrailsConfig;
  readonly nodes: ReadonlyArray<WorkflowSlotNode>;
  readonly edges: ReadonlyArray<WorkflowEdge>;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
}

export interface WorkflowBinding {
  readonly blueprintId: string;
  /** nodeId -> agentId (或 null 解绑) */
  readonly slotBindings: Readonly<Record<string, string | null>>;
}

export interface WorkflowBlueprintValidationResult {
  readonly valid: boolean;
  readonly runnable: boolean;
  readonly errors: ReadonlyArray<string>;
  readonly unboundSlotIds: ReadonlyArray<string>;
  readonly topologicalOrder: ReadonlyArray<string>;
}

const NODE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_-]{1,63}$/;

export function isDependencyEdge(edge: WorkflowEdge): boolean {
  return edge.kind === 'SEQUENCE' || edge.kind === 'DELEGATE';
}

/**
 * 计算 DAG 依赖边（SEQUENCE / DELEGATE）的拓扑排序；若存在环路返回 null。
 */
export function computeTopologicalOrder(
  nodes: ReadonlyArray<WorkflowSlotNode>,
  edges: ReadonlyArray<WorkflowEdge>,
): ReadonlyArray<string> | null {
  const inDegree = new Map<string, number>();
  const adjacency = new Map<string, string[]>();

  for (const node of nodes) {
    inDegree.set(node.nodeId, 0);
    adjacency.set(node.nodeId, []);
  }

  for (const edge of edges) {
    if (!isDependencyEdge(edge)) {
      continue;
    }
    if (!inDegree.has(edge.fromNodeId) || !inDegree.has(edge.toNodeId)) {
      continue;
    }
    adjacency.get(edge.fromNodeId)!.push(edge.toNodeId);
    inDegree.set(edge.toNodeId, (inDegree.get(edge.toNodeId) ?? 0) + 1);
  }

  const queue: string[] = [];
  for (const node of nodes) {
    if ((inDegree.get(node.nodeId) ?? 0) === 0) {
      queue.push(node.nodeId);
    }
  }

  const order: string[] = [];
  while (queue.length > 0) {
    const current = queue.shift()!;
    order.push(current);
    for (const next of adjacency.get(current) ?? []) {
      const nextDeg = (inDegree.get(next) ?? 1) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) {
        queue.push(next);
      }
    }
  }

  return order.length === nodes.length ? order : null;
}

/**
 * 沿依赖边计算某个节点的所有下游可达节点 ID（含自身），用于 DAG 分叉回退时精准标记 SUPERSEDED。
 */
export function getDownstreamClosure(
  blueprint: WorkflowBlueprint,
  startNodeId: string,
): ReadonlySet<string> {
  const visited = new Set<string>([startNodeId]);
  const queue: string[] = [startNodeId];
  while (queue.length > 0) {
    const current = queue.shift()!;
    for (const edge of blueprint.edges) {
      if (isDependencyEdge(edge) && edge.fromNodeId === current && !visited.has(edge.toNodeId)) {
        visited.add(edge.toNodeId);
        queue.push(edge.toNodeId);
      }
    }
  }
  return visited;
}

/**
 * 获取某节点在依赖边上的全部直接前置节点 ID。
 */
export function getDirectUpstreamNodeIds(
  blueprint: WorkflowBlueprint,
  nodeId: string,
): ReadonlyArray<string> {
  const parents = new Set<string>();
  for (const edge of blueprint.edges) {
    if (isDependencyEdge(edge) && edge.toNodeId === nodeId) {
      parents.add(edge.fromNodeId);
    }
  }
  return [...parents];
}

/**
 * 校验工作流蓝图的结构合法性、DAG 无环性与槽位装配完整性。
 */
export function validateWorkflowBlueprint(
  blueprint: WorkflowBlueprint,
  options?: {
    readonly requireFullyBound?: boolean;
    readonly knownAgentIds?: ReadonlySet<string>;
  },
): WorkflowBlueprintValidationResult {
  const errors: string[] = [];
  if (!String(blueprint.blueprintId ?? '').trim()) {
    errors.push('工作流蓝图缺少 blueprintId');
  }
  if (!String(blueprint.name ?? '').trim()) {
    errors.push('工作流蓝图缺少名称 (name)');
  }
  if (!Array.isArray(blueprint.nodes) || blueprint.nodes.length === 0) {
    errors.push('工作流蓝图必须包含至少一个岗位槽位 (nodes)');
    return { valid: false, runnable: false, errors, unboundSlotIds: [], topologicalOrder: [] };
  }

  const seenNodeIds = new Set<string>();
  const unboundSlotIds: string[] = [];

  for (const node of blueprint.nodes) {
    const id = String(node.nodeId ?? '').trim();
    if (!id || !NODE_ID_PATTERN.test(id)) {
      errors.push(`槽位 nodeId [${id}] 非法：需字母开头，2-64 位 [A-Za-z0-9_-]`);
    } else if (seenNodeIds.has(id)) {
      errors.push(`存在重复的槽位标识: [${id}]`);
    } else {
      seenNodeIds.add(id);
    }
    if (!String(node.slotName ?? '').trim()) {
      errors.push(`槽位 [${id}] 必须填写名称 (slotName)`);
    }
    if (!node.boundAgentId || !String(node.boundAgentId).trim()) {
      unboundSlotIds.push(id);
    } else if (options?.knownAgentIds && !options.knownAgentIds.has(node.boundAgentId)) {
      errors.push(`槽位 [${id}] 绑定的 Agent [${node.boundAgentId}] 不存在`);
    }
  }

  for (const edge of blueprint.edges) {
    if (!seenNodeIds.has(edge.fromNodeId)) {
      errors.push(`连线 [${edge.edgeId}] 起点节点 [${edge.fromNodeId}] 不存在`);
    }
    if (!seenNodeIds.has(edge.toNodeId)) {
      errors.push(`连线 [${edge.edgeId}] 终点节点 [${edge.toNodeId}] 不存在`);
    }
    if (edge.fromNodeId === edge.toNodeId) {
      errors.push(`连线 [${edge.edgeId}] 不能自环指向同一节点 [${edge.fromNodeId}]`);
    }
  }

  const topo = computeTopologicalOrder(blueprint.nodes, blueprint.edges);
  if (topo === null) {
    errors.push('工作流依赖边（SEQUENCE / DELEGATE）存在环路，请改用 LOOP_BACK 边声明回退闭环');
  }

  const structuralValid = errors.length === 0;
  const runnable = structuralValid && unboundSlotIds.length === 0;

  if (options?.requireFullyBound && unboundSlotIds.length > 0) {
    errors.push(
      `工作流尚有 ${unboundSlotIds.length} 个未装配 Agent 的空位槽位：[${unboundSlotIds.join(', ')}]，请先完成装配后再启动`,
    );
  }

  return {
    valid: errors.length === 0,
    runnable,
    errors,
    unboundSlotIds,
    topologicalOrder: topo ?? [],
  };
}

/**
 * 将槽位装配表应用到工作流蓝图，自动更新 status（无空位 → READY，有空位 → DRAFT）并递增版本号。
 */
export function applyBindingsToBlueprint(
  blueprint: WorkflowBlueprint,
  binding: WorkflowBinding,
): WorkflowBlueprint {
  const updatedNodes: WorkflowSlotNode[] = blueprint.nodes.map((node) => {
    if (Object.prototype.hasOwnProperty.call(binding.slotBindings, node.nodeId)) {
      const nextAgent = binding.slotBindings[node.nodeId];
      return {
        ...node,
        boundAgentId: nextAgent && nextAgent.trim().length > 0 ? nextAgent.trim() : null,
      };
    }
    return node;
  });
  const hasUnbound = updatedNodes.some((n) => !n.boundAgentId);
  return {
    ...blueprint,
    nodes: updatedNodes,
    status: hasUnbound ? 'DRAFT' : 'READY',
    version: blueprint.version + 1,
    updatedAtIso: new Date().toISOString(),
  };
}
