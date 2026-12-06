/**
 * @file IAgentRuntime.ts
 * @description 双 Runtime 抽象接口（Phase 3）：
 * - `BuiltinAgentRuntime`（一等公民，100% 私有化脱敏可控、多轮 ReAct + Agentic RAG + 渐进式 Skill + 独立盲审）；
 * - `AcpRuntimeAdapter`（可选扩展点，通过 JSON-RPC 2.0 挂载开放 ACP Agent 并强制劫持模型请求回内网网关）。
 */

import type { AgentProfile, AgentRuntimeType } from '../../domain/agentProfile.ts';
import type { IDomainArtifactContract, ProjectProposalContract } from '../../domain/contracts.ts';
import type { MidTurnExecutionCheckpoint } from './ExecutionCheckpointStore.ts';
import type { HarnessPlanStep } from './HarnessHooks.ts';

export type AgentRuntimeTraceKind =
  | 'PLAN'
  | 'TOOL_CALL'
  | 'DELEGATE'
  | 'STOP_HOOK_REJECT'
  | 'COMPACTION'
  | 'CRITIQUE'
  | 'FINAL'
  | 'PERMISSION';

export interface AgentRuntimeTraceStep {
  readonly stepIndex: number;
  readonly kind: AgentRuntimeTraceKind;
  readonly title: string;
  readonly toolName?: string;
  readonly argsSummary?: string;
  readonly resultSummary?: string;
  readonly durationMs: number;
  readonly tokensUsed?: number;
}

export interface AgentPermissionDecision {
  readonly allowed: boolean;
  readonly reason?: string;
}

export interface AgentRuntimeExecuteRequest {
  readonly profile: AgentProfile;
  readonly runId: string;
  readonly branchId: string;
  readonly nodeId: string;
  readonly slotName: string;
  readonly responsibilityPrompt: string;
  readonly proposal: ProjectProposalContract;
  readonly upstreamArtifacts: ReadonlyMap<string, IDomainArtifactContract>;
  readonly digestFieldsByNode?: ReadonlyMap<string, ReadonlyArray<string>>;
  readonly historicalLessons: ReadonlyArray<string>;
  readonly humanFeedbackDirective: string | null;
  readonly outputSchema?: Record<string, unknown>;
  readonly priorViolations?: ReadonlyArray<string>;
  readonly previousCandidate?: Record<string, unknown> | null;
  readonly attemptIndex: number;
  readonly workingDir?: string;
  /** 交卷前 StopHook 强制要求已调用的验证工具清单 */
  readonly requiredVerificationTools?: ReadonlyArray<string>;
  /** 子代理委托当前深度（防递归死循环，默认 0，上限 2） */
  readonly delegationDepth?: number;
  readonly maxDelegationDepth?: number;
  /** 从事中审批断点无损续跑时传入 */
  readonly resumeCheckpoint?: MidTurnExecutionCheckpoint;
  readonly resumeDecision?: { readonly approved: boolean; readonly comment?: string };
  readonly onProgress?: (headline: string, detail?: Record<string, unknown>) => void;
  readonly onPermissionCheck?: (action: {
    readonly toolName: string;
    readonly args: Record<string, unknown>;
    readonly reason: string;
  }) => Promise<AgentPermissionDecision>;
}

export interface AgentRuntimeExecuteResult {
  readonly rawContent: string;
  readonly promptPayload?: string;
  readonly tokensConsumed: number;
  readonly costUsd: number;
  readonly usageEstimated: boolean;
  readonly usedLiveGateway: boolean;
  readonly modelIdentifier: string;
  readonly trace: ReadonlyArray<AgentRuntimeTraceStep>;
  readonly toolsInvoked: ReadonlyArray<string>;
  readonly loadedSkills: ReadonlyArray<string>;
  readonly planSteps?: ReadonlyArray<HarnessPlanStep>;
  readonly delegatedAgents?: ReadonlyArray<string>;
  readonly kbHitsCount: number;
  readonly critiquePassed?: boolean;
  readonly critiqueNotes?: ReadonlyArray<string>;
}

export interface IAgentRuntime {
  readonly runtimeType: AgentRuntimeType;
  execute(request: AgentRuntimeExecuteRequest): Promise<AgentRuntimeExecuteResult>;
}
