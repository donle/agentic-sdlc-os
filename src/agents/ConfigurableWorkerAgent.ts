/**
 * @file ConfigurableWorkerAgent.ts
 * @description 通用配置驱动型职能 Agent（Phase 3）：
 *
 * 彻底取代“每新增一个岗位就写一个 TS 子类”的模式：
 * - 由 `AgentProfile`（人设 + 专属知识库 + 渐进式 Skill + 专属 MCP + 模型策略）与槽位职责动态实例化；
 * - 复用 `AbstractWorkerAgent` 的完整治理生命周期（双层语义缓存、Token 预算守卫、动态 JSON Schema 校验与自愈重试、
 *   `FalseConsensusGuard` 防虚假共识、意图达成遥测追踪）；
 * - 支持挂载 `BuiltinAgentRuntime`（一等公民）或 `AcpRuntimeAdapter`（可选外部 ACP 扩展）。
 */

import { DynamicJsonArtifactContract, type IDomainArtifactContract } from '../domain/contracts.ts';
import type { AgentDialogueTurn } from '../domain/models.ts';
import type { AgentProfile } from '../domain/agentProfile.ts';
import {
  AgentRole,
  BusinessRiskLevel,
  IntentFulfillmentStatus,
  ModelRoutingTier,
  SnapshotLifecycleState,
  WorkflowStageId,
} from '../domain/enums.ts';
import { WorkflowDomainEvent, WorkflowEventBus } from '../patterns/EventBus.ts';
import { FalseConsensusGuard } from '../patterns/FalseConsensusGuard.ts';
import { ModelRouterGateway } from '../patterns/ModelRouterGateway.ts';
import {
  IntentExecutionTraceRecord,
  IntentFulfillmentTracker,
} from '../telemetry/IntentFulfillmentTracker.ts';
import { PromptCacheManager } from '../telemetry/PromptCacheManager.ts';
import {
  AgentExecutionInputContext,
  AgentExecutionOutcome,
  RecognizedStageIntent,
  StageContractError,
  TokenBudgetExceededError,
} from './AbstractWorkerAgent.ts';
import { ArtifactContractFactory } from './deserialize/ArtifactContractFactory.ts';
import { JsonExtractor } from './prompt/JsonExtractor.ts';
import type {
  AgentPermissionDecision,
  AgentRuntimeExecuteResult,
  IAgentRuntime,
} from './runtime/IAgentRuntime.ts';
import {
  ToolApprovalSuspendedError,
  type MidTurnExecutionCheckpoint,
} from './runtime/ExecutionCheckpointStore.ts';

export class ConfigurableWorkerAgent {
  public readonly profile: AgentProfile;
  public readonly role: AgentRole;
  public readonly stageId: WorkflowStageId;
  public readonly slotName: string;
  public readonly responsibilityPrompt: string;
  public readonly outputSchema?: Record<string, unknown>;
  public readonly digestFieldsByNode?: ReadonlyMap<string, ReadonlyArray<string>>;
  private readonly runtime: IAgentRuntime;
  private readonly eventBus: WorkflowEventBus;
  private readonly cacheManager: PromptCacheManager;
  private readonly fulfillmentTracker: IntentFulfillmentTracker;
  private readonly modelRouter: ModelRouterGateway;
  private readonly falseConsensusGuard: FalseConsensusGuard;
  private readonly maxExecutionRetries: number;
  private readonly maxDelegationDepth?: number;
  private readonly workingDir?: string;
  private readonly requiredVerificationTools?: ReadonlyArray<string>;
  private readonly permissionHandler?: (action: {
    readonly toolName: string;
    readonly args: Record<string, unknown>;
    readonly reason: string;
  }) => Promise<AgentPermissionDecision>;
  private lastRuntimeResult: AgentRuntimeExecuteResult | null = null;

  public constructor(params: {
    profile: AgentProfile;
    nodeId: string;
    slotName: string;
    responsibilityPrompt: string;
    runtime: IAgentRuntime;
    eventBus: WorkflowEventBus;
    cacheManager: PromptCacheManager;
    fulfillmentTracker: IntentFulfillmentTracker;
    modelRouter: ModelRouterGateway;
    falseConsensusGuard: FalseConsensusGuard;
    outputSchema?: Record<string, unknown>;
    digestFieldsByNode?: ReadonlyMap<string, ReadonlyArray<string>>;
    maxExecutionRetries?: number;
    maxDelegationDepth?: number;
    workingDir?: string;
    requiredVerificationTools?: ReadonlyArray<string>;
    permissionHandler?: (action: {
      readonly toolName: string;
      readonly args: Record<string, unknown>;
      readonly reason: string;
    }) => Promise<AgentPermissionDecision>;
  }) {
    this.profile = params.profile;
    this.role = (params.profile.legacyRoleCode ?? params.profile.agentId) as AgentRole;
    this.stageId = params.nodeId as WorkflowStageId;
    this.slotName = params.slotName;
    this.responsibilityPrompt = params.responsibilityPrompt;
    this.outputSchema = params.outputSchema ?? params.profile.defaultOutputSchema;
    this.digestFieldsByNode = params.digestFieldsByNode;
    this.runtime = params.runtime;
    this.eventBus = params.eventBus;
    this.cacheManager = params.cacheManager;
    this.fulfillmentTracker = params.fulfillmentTracker;
    this.modelRouter = params.modelRouter;
    this.falseConsensusGuard = params.falseConsensusGuard;
    this.maxExecutionRetries = params.maxExecutionRetries ?? 2;
    this.maxDelegationDepth = params.maxDelegationDepth;
    this.workingDir = params.workingDir;
    this.requiredVerificationTools = params.requiredVerificationTools;
    this.permissionHandler = params.permissionHandler;
  }

  public getLastRuntimeResult(): AgentRuntimeExecuteResult | null {
    return this.lastRuntimeResult;
  }

  public async executeStagePipeline(
    context: AgentExecutionInputContext,
    options?: {
      readonly skipCache?: boolean;
      readonly resumeCheckpoint?: MidTurnExecutionCheckpoint;
      readonly resumeDecision?: { readonly approved: boolean; readonly comment?: string };
    },
  ): Promise<AgentExecutionOutcome<DynamicJsonArtifactContract>> {
    const primaryTier = this.profile.modelPolicy.primaryTier;
    const endpoint = this.modelRouter.resolveEndpoint(primaryTier);
    const recognizedIntent = new RecognizedStageIntent(
      `CONFIGURABLE_${String(this.stageId)
        .toUpperCase()
        .replace(/[^A-Z0-9_]/g, '_')}`,
      `[${this.slotName}] ${this.responsibilityPrompt.slice(0, 80)}`,
      0.95,
    );

    const dialogueTurns: AgentDialogueTurn[] = [];
    const reqList = Object.entries(context.proposal.requirementDescriptions ?? {});
    const reqPreview =
      reqList.length > 0
        ? reqList.map(([id, desc]) => `• ${id}: ${desc}`).join('\n')
        : context.proposal.summary;
    const upstreamPreview = Array.from(context.upstreamArtifacts.entries())
      .map(([sid, art]) => `• 上游 [${sid}]: ${art.summary}`)
      .join('\n');

    dialogueTurns.push({
      turnId: `TURN-DISP-${context.runId}-${String(this.stageId)}-${Date.now().toString(36)}`,
      stageId: this.stageId,
      kind: 'SUPERVISOR_DISPATCH',
      attempt: 0,
      senderRole: AgentRole.SUPERVISOR,
      receiverRole: this.role,
      senderLabel: '总控 Agent',
      headline: `总控 Agent 向 ${this.profile.name} 派发【${this.slotName}】任务`,
      body: [
        `项目：《${context.proposal.title}》`,
        `岗位职责：${this.responsibilityPrompt}`,
        `核心诉求：\n${reqPreview}`,
        upstreamPreview ? `上游交接产物：\n${upstreamPreview}` : '上游输入：项目立项提案',
        context.humanFeedbackDirective ? `人类返工指令：${context.humanFeedbackDirective}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
      timestampIso: new Date().toISOString(),
    });

    this.broadcast(
      context,
      SnapshotLifecycleState.RECOGNIZING_INTENT,
      `[${this.profile.name}] 正在准备执行岗位【${this.slotName}】任务...`,
      { agentId: this.profile.agentId, runtimeType: this.runtime.runtimeType },
    );

    const promptSpecHash = `${this.profile.agentId}:${this.profile.updatedAtIso}:${this.responsibilityPrompt.length}`;
    const exactKey = this.cacheManager.buildExactCacheKey({
      stageId: this.stageId,
      agentRole: this.role,
      proposalTitle: context.proposal.title,
      requirementIds: context.proposal.coreRequirementIds,
      feedbackInstruction: context.humanFeedbackDirective ?? undefined,
    });
    const semanticIntentText = this.cacheManager.buildSemanticIntentText({
      stageId: this.stageId,
      agentRole: this.role,
      intentDescription: recognizedIntent.intentDescription,
      requirementDescriptions: context.proposal.requirementDescriptions,
      feedbackInstruction: context.humanFeedbackDirective ?? undefined,
    });

    if (!options?.skipCache) {
      const cacheOutcome = await this.cacheManager.lookup<DynamicJsonArtifactContract>(
        exactKey,
        semanticIntentText,
        {
          minQualityRank: endpoint.capabilities.qualityRank,
          promptSpecHash,
          stageId: this.stageId,
        },
      );
      if (cacheOutcome.isHit && cacheOutcome.cachedArtifact !== null) {
        const scopeDiff = this.falseConsensusGuard.evaluateScopeIntegrity(
          context.proposal,
          cacheOutcome.cachedArtifact,
        );
        this.broadcast(
          context,
          SnapshotLifecycleState.CACHE_HIT,
          `[${this.profile.name}] 命中 ${cacheOutcome.cacheLayer} 缓存，直接复用已校验交付物`,
        );
        this.fulfillmentTracker.recordTrace(
          new IntentExecutionTraceRecord({
            traceId: `TRACE-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
            runId: context.runId,
            branchId: context.branchId,
            stageId: this.stageId,
            agentRole: this.role,
            recognizedIntentCode: recognizedIntent.intentCode,
            intentConfidence: recognizedIntent.confidenceScore,
            retryCount: 0,
            retryReasons: [],
            cacheHit: true,
            fulfillmentStatus: IntentFulfillmentStatus.FULFILLED_VIA_CACHE,
            tokensConsumed: 0,
            retryOverheadTokens: 0,
            costUsd: 0,
          }),
        );
        dialogueTurns.push({
          turnId: `TURN-CACHE-${context.runId}-${String(this.stageId)}-${Date.now().toString(36)}`,
          stageId: this.stageId,
          kind: 'CACHE_REUSE',
          attempt: 0,
          senderRole: this.role,
          receiverRole: 'CACHE_ENGINE',
          senderLabel: this.profile.name,
          headline: `命中 ${cacheOutcome.cacheLayer} 语义缓存，直接复用已验证方案`,
          body: cacheOutcome.cachedArtifact.summary,
          modelUsed: endpoint.modelIdentifier,
          tokensConsumed: 0,
          usedLiveGateway: false,
          timestampIso: new Date().toISOString(),
        });
        return new AgentExecutionOutcome({
          artifact: cacheOutcome.cachedArtifact,
          modelUsed: `${endpoint.modelIdentifier} (${cacheOutcome.cacheLayer}_CACHE)`,
          cacheHit: true,
          cacheLayer: cacheOutcome.cacheLayer,
          retryCount: 0,
          tokensConsumed: 0,
          costUsd: 0,
          usageEstimated: false,
          usedFallbackTemplate: false,
          scopeDiffReport: scopeDiff,
          recognizedIntent,
          dialogueTurns,
        });
      }
    }

    let attemptIndex = 0;
    let retryCount = 0;
    const retryReasons: string[] = [];
    let violations: string[] = [];
    let lastRawCandidate: Record<string, unknown> | null = null;
    let candidate: DynamicJsonArtifactContract | null = null;
    let totalTokens = 0;
    let retryOverheadTokens = 0;
    let totalCostUsd = 0;
    let usageEstimated = false;
    let usedFallbackTemplate = false;
    let modelUsed = endpoint.modelIdentifier;

    while (attemptIndex <= this.maxExecutionRetries) {
      if (context.tokenBudgetRemaining >= 0 && context.tokenBudgetRemaining - totalTokens < 400) {
        throw new TokenBudgetExceededError(
          this.stageId,
          Math.max(0, context.tokenBudgetRemaining - totalTokens),
        );
      }

      this.broadcast(
        context,
        attemptIndex === 0 ? SnapshotLifecycleState.EXECUTING : SnapshotLifecycleState.RETRYING,
        attemptIndex === 0
          ? `[${this.profile.name}] 正在通过 ${this.runtime.runtimeType} 引擎执行【${this.slotName}】...`
          : `[${this.profile.name}] 第 ${attemptIndex}/${this.maxExecutionRetries} 次自愈重试修正契约违规...`,
        { attemptIndex, violations },
      );

      let rtResult: AgentRuntimeExecuteResult;
      try {
        rtResult = await this.runtime.execute({
          profile: this.profile,
          runId: context.runId,
          branchId: context.branchId,
          nodeId: String(this.stageId),
          slotName: this.slotName,
          responsibilityPrompt: this.responsibilityPrompt,
          proposal: context.proposal,
          upstreamArtifacts: context.upstreamArtifacts as ReadonlyMap<
            string,
            import('../domain/contracts.ts').IDomainArtifactContract
          >,
          digestFieldsByNode: this.digestFieldsByNode,
          historicalLessons: context.historicalRejectionLessons,
          humanFeedbackDirective: context.humanFeedbackDirective,
          outputSchema: this.outputSchema,
          priorViolations: violations,
          previousCandidate: lastRawCandidate,
          attemptIndex,
          workingDir: this.workingDir,
          requiredVerificationTools: this.requiredVerificationTools,
          ...(this.maxDelegationDepth !== undefined
            ? { maxDelegationDepth: this.maxDelegationDepth }
            : {}),
          resumeCheckpoint: attemptIndex === 0 ? options?.resumeCheckpoint : undefined,
          resumeDecision: attemptIndex === 0 ? options?.resumeDecision : undefined,
          onProgress: (headline, detail) =>
            this.broadcast(context, SnapshotLifecycleState.EXECUTING, headline, detail),
          onPermissionCheck: this.permissionHandler,
        });
      } catch (err) {
        if (err instanceof ToolApprovalSuspendedError) {
          throw err; // 事中审批暂停：直接向上透传给编排器挂起节点，不做重试
        }
        throw err;
      }

      this.lastRuntimeResult = rtResult;
      totalTokens += rtResult.tokensConsumed;
      totalCostUsd += rtResult.costUsd;
      usageEstimated = usageEstimated || rtResult.usageEstimated;
      usedFallbackTemplate = usedFallbackTemplate || !rtResult.usedLiveGateway;
      modelUsed = rtResult.modelIdentifier;
      if (attemptIndex > 0) {
        retryOverheadTokens += rtResult.tokensConsumed;
      }

      const traceLines = rtResult.trace
        .filter(
          (step) => step.kind === 'TOOL_CALL' || step.kind === 'DELEGATE' || step.kind === 'PLAN',
        )
        .map((step) => `• ${step.title}${step.resultSummary ? `：${step.resultSummary}` : ''}`)
        .join('\n');

      dialogueTurns.push({
        turnId: `TURN-ASK-${context.runId}-${String(this.stageId)}-A${attemptIndex}-${Date.now().toString(36)}`,
        stageId: this.stageId,
        kind: 'AGENT_TO_AI',
        attempt: attemptIndex,
        senderRole: this.role,
        receiverRole: 'AI_MODEL',
        senderLabel: this.profile.name,
        headline:
          attemptIndex === 0
            ? `向 AI (${rtResult.modelIdentifier}) 发送【${this.slotName}】执行指令`
            : `第 ${attemptIndex} 次重试：请 AI (${rtResult.modelIdentifier}) 按校验反馈修正输出`,
        body:
          attemptIndex === 0
            ? `${this.responsibilityPrompt}${traceLines ? `\n\n工具与知识库检索轨迹：\n${traceLines}` : ''}`
            : `待修正问题：${violations.join('；')}`,
        rawPayload: rtResult.promptPayload,
        modelUsed: rtResult.modelIdentifier,
        timestampIso: new Date().toISOString(),
      });

      const checkRes = this.validateCandidateContent(rtResult.rawContent);
      let roundStatusHeadline = `AI 返回结构化成果（消耗 ${rtResult.tokensConsumed} Tokens）`;
      let roundSummary = rtResult.rawContent.slice(0, 320);
      if (checkRes.parsedRaw) {
        lastRawCandidate = checkRes.parsedRaw;
      }
      if (checkRes.artifact) {
        roundSummary = [
          `核心结论：${checkRes.artifact.summary}`,
          checkRes.artifact.agentRationale ? `推理依据：${checkRes.artifact.agentRationale}` : '',
        ]
          .filter(Boolean)
          .join('\n');
        dialogueTurns.push({
          turnId: `TURN-ANS-${context.runId}-${String(this.stageId)}-A${attemptIndex}-${Date.now().toString(36)}`,
          stageId: this.stageId,
          kind: 'AI_TO_AGENT',
          attempt: attemptIndex,
          senderRole: 'AI_MODEL',
          receiverRole: this.role,
          senderLabel: `AI 模型 (${rtResult.modelIdentifier})`,
          headline: roundStatusHeadline,
          body: roundSummary,
          rawPayload: rtResult.rawContent.slice(0, 4000),
          modelUsed: rtResult.modelIdentifier,
          tokensConsumed: rtResult.tokensConsumed,
          usedLiveGateway: rtResult.usedLiveGateway,
          timestampIso: new Date().toISOString(),
        });
        candidate = checkRes.artifact;
        break;
      }
      violations = checkRes.violations;
      if (checkRes.stage === 'json') {
        roundStatusHeadline = `AI 返回格式需修正（消耗 ${rtResult.tokensConsumed} Tokens）`;
      } else if (checkRes.stage === 'parse') {
        roundStatusHeadline = `AI 返回缺少必填字段（消耗 ${rtResult.tokensConsumed} Tokens）`;
      } else {
        roundStatusHeadline = `AI 返回未完全达标（消耗 ${rtResult.tokensConsumed} Tokens）`;
      }

      dialogueTurns.push({
        turnId: `TURN-ANS-${context.runId}-${String(this.stageId)}-A${attemptIndex}-${Date.now().toString(36)}`,
        stageId: this.stageId,
        kind: 'AI_TO_AGENT',
        attempt: attemptIndex,
        senderRole: 'AI_MODEL',
        receiverRole: this.role,
        senderLabel: `AI 模型 (${rtResult.modelIdentifier})`,
        headline: roundStatusHeadline,
        body: roundSummary,
        rawPayload: rtResult.rawContent.slice(0, 4000),
        modelUsed: rtResult.modelIdentifier,
        tokensConsumed: rtResult.tokensConsumed,
        usedLiveGateway: rtResult.usedLiveGateway,
        timestampIso: new Date().toISOString(),
      });

      if (rtResult.usedLiveGateway && rtResult.rawContent.trim().length > 0) {
        const repaired = await this.tryOneShotJsonRepair({
          rawContent: rtResult.rawContent,
          violations,
          tier: primaryTier,
        });
        totalTokens += repaired.tokensConsumed;
        totalCostUsd += repaired.costUsd;
        retryOverheadTokens += repaired.tokensConsumed;
        if (repaired.artifact) {
          dialogueTurns.push({
            turnId: `TURN-JSONFIX-${context.runId}-${String(this.stageId)}-A${attemptIndex}-${Date.now().toString(36)}`,
            stageId: this.stageId,
            kind: 'CONTRACT_RETRY',
            attempt: attemptIndex,
            senderRole: this.role,
            receiverRole: 'AI_MODEL',
            senderLabel: this.profile.name,
            headline: '格式/字段异常已通过单次轻量 JSON 修复恢复（免全量重跑 ReAct）',
            body: `修复问题：${violations.join('；')}`,
            timestampIso: new Date().toISOString(),
          });
          dialogueTurns.push({
            turnId: `TURN-ANS-FIX-${context.runId}-${String(this.stageId)}-A${attemptIndex}-${Date.now().toString(36)}`,
            stageId: this.stageId,
            kind: 'AI_TO_AGENT',
            attempt: attemptIndex,
            senderRole: 'AI_MODEL',
            receiverRole: this.role,
            senderLabel: `AI 模型 (${rtResult.modelIdentifier})`,
            headline: `单次轻量 JSON 修复通过（追加 ${repaired.tokensConsumed} Tokens）`,
            body: `核心结论：${repaired.artifact.summary}`,
            rawPayload: repaired.rawContent.slice(0, 4000),
            modelUsed: rtResult.modelIdentifier,
            tokensConsumed: repaired.tokensConsumed,
            usedLiveGateway: true,
            timestampIso: new Date().toISOString(),
          });
          candidate = repaired.artifact;
          break;
        }
      }

      dialogueTurns.push({
        turnId: `TURN-RETRY-${context.runId}-${String(this.stageId)}-A${attemptIndex}-${Date.now().toString(36)}`,
        stageId: this.stageId,
        kind: 'CONTRACT_RETRY',
        attempt: attemptIndex,
        senderRole: this.role,
        receiverRole: 'AI_MODEL',
        senderLabel: this.profile.name,
        headline: `格式校验未通过（第 ${attemptIndex + 1} 次），要求重答`,
        body: `拦截原因：${violations.join('；')}`,
        timestampIso: new Date().toISOString(),
      });

      retryReasons.push(...violations);
      retryCount += 1;
      attemptIndex += 1;
    }

    if (candidate === null) {
      this.fulfillmentTracker.recordTrace(
        new IntentExecutionTraceRecord({
          traceId: `TRACE-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          runId: context.runId,
          branchId: context.branchId,
          stageId: this.stageId,
          agentRole: this.role,
          recognizedIntentCode: recognizedIntent.intentCode,
          intentConfidence: recognizedIntent.confidenceScore,
          retryCount,
          retryReasons,
          cacheHit: false,
          fulfillmentStatus: IntentFulfillmentStatus.FAILED_CONTRACT,
          tokensConsumed: totalTokens,
          retryOverheadTokens,
          costUsd: totalCostUsd,
        }),
      );
      throw new StageContractError(this.stageId, retryReasons, retryCount);
    }

    const scopeDiffReport = this.falseConsensusGuard.evaluateScopeIntegrity(
      context.proposal,
      candidate,
    );

    if (
      !options?.skipCache &&
      candidate.passed !== false &&
      !scopeDiffReport.hasUnauthorizedScopeReduction
    ) {
      await this.cacheManager.storeVerifiedArtifact({
        exactKey,
        semanticIntentText,
        artifact: candidate,
        estimatedTokens: totalTokens - retryOverheadTokens,
        estimatedCostUsd: totalCostUsd,
        modelQualityRank: endpoint.capabilities.qualityRank,
        modelIdentifier: modelUsed,
        promptSpecHash,
        stageId: this.stageId,
      });
    }

    this.fulfillmentTracker.recordTrace(
      new IntentExecutionTraceRecord({
        traceId: `TRACE-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        runId: context.runId,
        branchId: context.branchId,
        stageId: this.stageId,
        agentRole: this.role,
        recognizedIntentCode: recognizedIntent.intentCode,
        intentConfidence: recognizedIntent.confidenceScore,
        retryCount,
        retryReasons,
        cacheHit: false,
        fulfillmentStatus:
          retryCount === 0
            ? IntentFulfillmentStatus.FULFILLED_ON_FIRST_TRY
            : IntentFulfillmentStatus.FULFILLED_AFTER_RETRY,
        tokensConsumed: totalTokens,
        retryOverheadTokens,
        costUsd: totalCostUsd,
      }),
    );

    return new AgentExecutionOutcome({
      artifact: candidate,
      modelUsed,
      cacheHit: false,
      cacheLayer: 'MISS',
      retryCount,
      tokensConsumed: totalTokens,
      costUsd: Number(totalCostUsd.toFixed(6)),
      usageEstimated,
      usedFallbackTemplate,
      scopeDiffReport,
      recognizedIntent,
      dialogueTurns,
    });
  }

  private validateCandidateContent(rawContent: string): {
    readonly artifact: DynamicJsonArtifactContract | null;
    readonly parsedRaw: Record<string, unknown> | null;
    readonly violations: string[];
    readonly stage: 'ok' | 'json' | 'parse' | 'contract';
  } {
    const extracted = JsonExtractor.extract(rawContent);
    if (!extracted.ok) {
      return {
        artifact: null,
        parsedRaw: null,
        violations: [`OUTPUT_NOT_JSON: ${extracted.error ?? ''}`],
        stage: 'json',
      };
    }
    const parsedRaw = extracted.value as Record<string, unknown>;
    const parsed = ArtifactContractFactory.parse(String(this.stageId), parsedRaw, {
      allowDynamic: true,
      producerRole: String(this.role),
      outputSchema: this.outputSchema,
    });
    if (!parsed.ok || !parsed.artifact) {
      return {
        artifact: null,
        parsedRaw,
        violations: [...parsed.violations],
        stage: 'parse',
      };
    }
    const check = parsed.artifact.validateContractIntegrity();
    if (!check.isValid()) {
      return {
        artifact: null,
        parsedRaw,
        violations: [...check.getViolations()],
        stage: 'contract',
      };
    }
    const artifact =
      parsed.artifact instanceof DynamicJsonArtifactContract
        ? parsed.artifact
        : wrapStageArtifactForDag(
            String(this.stageId),
            String(this.role),
            parsed.artifact,
            parsedRaw,
          );
    return {
      artifact,
      parsedRaw,
      violations: [],
      stage: 'ok',
    };
  }

  private async tryOneShotJsonRepair(params: {
    readonly rawContent: string;
    readonly violations: ReadonlyArray<string>;
    readonly tier: ModelRoutingTier;
  }): Promise<{
    readonly artifact: DynamicJsonArtifactContract | null;
    readonly rawContent: string;
    readonly tokensConsumed: number;
    readonly costUsd: number;
  }> {
    const res = await this.modelRouter.invokeChatMessages({
      tier: params.tier,
      messages: [
        {
          role: 'system',
          content:
            '你是 JSON 契约修复器。请在不删减实质内容与业务结论的前提下，仅修复 JSON 语法或补全缺失字段，并只输出一个合法 JSON 对象。',
        },
        {
          role: 'user',
          content: `待修复校验问题：\n- ${params.violations.join('\n- ')}\n\n原始输出片段：\n${params.rawContent.slice(0, 16000)}`,
        },
      ],
      jsonSchema: this.outputSchema
        ? {
            name: `${String(this.stageId).toLowerCase()}_contract`,
            schema: this.outputSchema,
          }
        : undefined,
      temperature: 0.1,
      fallbackContentGenerator: () => '',
    });
    if (!res.usedLiveGateway || res.content.trim().length === 0) {
      return {
        artifact: null,
        rawContent: '',
        tokensConsumed: res.receipt.totalTokens,
        costUsd: res.receipt.estimatedCostUsd,
      };
    }
    const validated = this.validateCandidateContent(res.content);
    return {
      artifact: validated.artifact,
      rawContent: res.content,
      tokensConsumed: res.receipt.totalTokens,
      costUsd: res.receipt.estimatedCostUsd,
    };
  }

  private broadcast(
    context: AgentExecutionInputContext,
    state: SnapshotLifecycleState,
    headline: string,
    detailPayload?: Record<string, unknown>,
  ): void {
    this.eventBus.publishEvent(
      new WorkflowDomainEvent({
        eventId: `EVT-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        runId: context.runId,
        branchId: context.branchId,
        stageId: this.stageId,
        agentRole: this.role,
        lifecycleState: state,
        headline,
        detailPayload,
      }),
    );
  }
}

function readDeclaredRisk(raw: unknown): BusinessRiskLevel {
  if (
    raw === BusinessRiskLevel.LOW ||
    raw === BusinessRiskLevel.MEDIUM ||
    raw === BusinessRiskLevel.HIGH ||
    raw === BusinessRiskLevel.CRITICAL
  ) {
    return raw;
  }
  return BusinessRiskLevel.LOW;
}

/** 标准阶段契约进入 DAG 时，保留原字段并补上门禁需要的风险/质询标记。 */
function wrapStageArtifactForDag(
  stageId: string,
  producerRole: string,
  artifact: IDomainArtifactContract,
  raw: Record<string, unknown>,
): DynamicJsonArtifactContract {
  const designNote =
    typeof raw.designChallengeNote === 'string' ? raw.designChallengeNote.trim() : '';
  const challengeNote =
    typeof raw.challengeNote === 'string' && raw.challengeNote.trim().length > 0
      ? raw.challengeNote.trim()
      : designNote.length > 0
        ? designNote
        : null;
  return new DynamicJsonArtifactContract({
    stageId,
    producerRole: artifact.producerRole || producerRole,
    contractType: artifact.contractType,
    summary: artifact.summary,
    coreRequirementIds: artifact.coreRequirementIds,
    payload: raw,
    riskFlags: Array.isArray(raw.riskFlags) ? raw.riskFlags.map(String) : [],
    declaredRiskLevel: readDeclaredRisk(raw.declaredRiskLevel),
    challengeNote,
    passed: raw.passed !== false,
    ...(artifact.agentRationale ? { agentRationale: artifact.agentRationale } : {}),
  });
}
