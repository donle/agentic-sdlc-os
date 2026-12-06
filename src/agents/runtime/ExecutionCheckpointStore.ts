/**
 * @file ExecutionCheckpointStore.ts
 * @description 工具调用级“断点挂起 → 人工审批 → 无损续跑”持久化存储（Harness 原语 #3）。
 *
 * 当 Agent 在多轮 ReAct 中途请求执行高危工具（`PreToolUse` 返回 `REQUIRE_APPROVAL`）时：
 * 1. 将当前完整会话 `messages[]`、`scratchpad`、`planSteps`、`loadedSkills` 与待审批 `pendingToolCall` 序列化落盘；
 * 2. 前端门禁展示审批请求，人类点击「允许执行」或「拒绝继续」；
 * 3. 编排器从断点原样恢复上下文继续执行剩余轮次，即使服务重启也可无损续跑。
 */

import type { OpenAiCompatibleChatMessage } from '../../patterns/ModelRouterGateway.ts';
import type { HarnessPlanStep } from './HarnessHooks.ts';

export type CheckpointStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'DENIED' | 'RESUMED';

export interface MidTurnExecutionCheckpoint {
  readonly checkpointId: string;
  readonly runId: string;
  readonly branchId: string;
  readonly nodeId: string;
  readonly agentId: string;
  readonly agentName: string;
  readonly status: CheckpointStatus;
  readonly reason: string;
  readonly stepReached: number;
  readonly pendingToolCall: {
    readonly id: string;
    readonly name: string;
    readonly args: Readonly<Record<string, unknown>>;
  };
  readonly messages: ReadonlyArray<OpenAiCompatibleChatMessage>;
  readonly scratchpad: Readonly<Record<string, string>>;
  readonly planSteps: ReadonlyArray<HarnessPlanStep>;
  readonly loadedSkills: ReadonlyArray<string>;
  readonly activeChecklist: ReadonlyArray<string>;
  readonly toolsInvoked: ReadonlyArray<string>;
  readonly createdAtIso: string;
  readonly resolvedAtIso?: string;
  readonly resolvedBy?: string;
  readonly resolvedComment?: string;
}

export class ToolApprovalSuspendedError extends Error {
  public readonly checkpoint: MidTurnExecutionCheckpoint;

  public constructor(checkpoint: MidTurnExecutionCheckpoint) {
    super(
      `工具调用 [${checkpoint.pendingToolCall.name}] 触发事中审批暂停（断点 ${checkpoint.checkpointId}）：${checkpoint.reason}`,
    );
    this.name = 'ToolApprovalSuspendedError';
    this.checkpoint = checkpoint;
  }
}

export class ExecutionCheckpointStore {
  private readonly checkpoints = new Map<string, MidTurnExecutionCheckpoint>();

  public saveCheckpoint(cp: MidTurnExecutionCheckpoint): MidTurnExecutionCheckpoint {
    this.checkpoints.set(cp.checkpointId, cp);
    return cp;
  }

  public getCheckpoint(checkpointId: string): MidTurnExecutionCheckpoint | undefined {
    return this.checkpoints.get(checkpointId);
  }

  public listCheckpoints(filter?: {
    runId?: string;
    status?: CheckpointStatus;
  }): ReadonlyArray<MidTurnExecutionCheckpoint> {
    let all = [...this.checkpoints.values()];
    if (filter?.runId) {
      all = all.filter((c) => c.runId === filter.runId);
    }
    if (filter?.status) {
      all = all.filter((c) => c.status === filter.status);
    }
    return all;
  }

  public resolveCheckpoint(params: {
    checkpointId: string;
    approved: boolean;
    resolvedBy: string;
    comment?: string;
  }): MidTurnExecutionCheckpoint {
    const existing = this.checkpoints.get(params.checkpointId);
    if (!existing) {
      throw new Error(`未找到执行断点 [${params.checkpointId}]`);
    }
    if (existing.status !== 'PENDING_APPROVAL') {
      throw new Error(`断点 [${params.checkpointId}] 当前状态为 ${existing.status}，不可重复审批`);
    }
    const updated: MidTurnExecutionCheckpoint = {
      ...existing,
      status: params.approved ? 'APPROVED' : 'DENIED',
      resolvedAtIso: new Date().toISOString(),
      resolvedBy: params.resolvedBy,
      resolvedComment: params.comment ?? '',
    };
    this.checkpoints.set(updated.checkpointId, updated);
    return updated;
  }

  public markResumed(checkpointId: string): void {
    const existing = this.checkpoints.get(checkpointId);
    if (existing) {
      this.checkpoints.set(checkpointId, { ...existing, status: 'RESUMED' });
    }
  }

  public exportSnapshot(): ReadonlyArray<MidTurnExecutionCheckpoint> {
    return [...this.checkpoints.values()];
  }

  public restoreSnapshot(items?: ReadonlyArray<MidTurnExecutionCheckpoint> | null): void {
    if (!items) {
      return;
    }
    for (const cp of items) {
      this.checkpoints.set(cp.checkpointId, cp);
    }
  }
}
