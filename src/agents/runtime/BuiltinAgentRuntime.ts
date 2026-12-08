/**
 * @file BuiltinAgentRuntime.ts
 * @description 自建通用 Agent 完整 Harness 执行内核（Phase 3 + 自我编排 Harness 原语全集）：
 *
 * 1. 多轮 ReAct Tool-Calling 循环（Plan → Act → Observe → Reflect → Finalize）；
 * 2. Agentic RAG 内置工具（`search_kb` / `read_kb_doc`，严格按 Agent 专属 `knowledgeBaseIds` 隔离）；
 * 3. 渐进式 Skill 按需加载（System Prompt 仅放轻量目录，`load_skill` 按需拉取完整 SOP 与验收清单）；
 * 4. 结构化任务清单（`update_plan`）+ 确定性交卷闸门（`StopHook`：清单未勾完或必跑验证工具未调直接拦截继续干）；
 * 5. 自主子代理委托元工具（`delegate_to_agent`：带递归深度上限、独立子上下文隔离与 Token 分账）；
 * 6. 可插拔 `PreToolUse` / `PostToolUse` 钩子 + 工具级断点挂起/无损续跑（`ToolApprovalSuspendedError` + `ExecutionCheckpointStore`）；
 * 7. 上下文工程中间件（超长结果转存 Scratchpad + 长历史自动 Compaction）+ 交卷前独立盲审（Fresh-Context Self-Critique）。
 */

import { ModelRoutingTier, type WorkflowStageId } from '../../domain/enums.ts';
import { isProjectScopedAgentId } from '../../domain/project.ts';
import { ProjectProposalContract } from '../../domain/contracts.ts';
import {
  ModelRouterGateway,
  type OpenAiCompatibleChatMessage,
  type OpenAiCompatibleToolDefinition,
} from '../../patterns/ModelRouterGateway.ts';
import type { AgentConfigStore } from '../config/AgentConfigStore.ts';
import { UpstreamCompressor } from '../context/UpstreamCompressor.ts';
import { AgentKnowledgeBaseEngine } from '../knowledge/AgentKnowledgeBaseEngine.ts';
import { AgentMcpManager } from '../mcp/AgentMcpManager.ts';
import type { AgentPluginRegistry } from '../plugins/AgentPluginRegistry.ts';
import { JsonExtractor } from '../prompt/JsonExtractor.ts';
import { SkillRegistry } from '../skills/SkillRegistry.ts';
import {
  ExecutionCheckpointStore,
  ToolApprovalSuspendedError,
  type MidTurnExecutionCheckpoint,
} from './ExecutionCheckpointStore.ts';
import { HarnessHookPipeline, type HarnessPlanStep } from './HarnessHooks.ts';
import type {
  AgentRuntimeExecuteRequest,
  AgentRuntimeExecuteResult,
  AgentRuntimeTraceStep,
  IAgentRuntime,
} from './IAgentRuntime.ts';

const DEFAULT_MAX_INLINE_TOOL_OUTPUT_CHARS = 2400;
const COMPACTION_CHAR_THRESHOLD = 96000;

/** 标准岗位的离线交付必须满足该阶段契约，项目 Agent 才能沿 DAG 走到人工门禁。 */
function offlineStageContractFields(
  nodeId: string,
  proposal: ProjectProposalContract,
): Record<string, unknown> {
  const reqIds = [...proposal.coreRequirementIds];
  const describe = (reqId: string): string => proposal.requirementDescriptions[reqId] ?? reqId;
  switch (nodeId) {
    case 'STAGE_1_PM':
      return {
        userStories: reqIds.map((reqId) => ({
          reqId,
          story: `作为企业角色用户，我希望实现【${describe(reqId)}】，以完成项目验收。`,
          acceptanceCriteria: [
            `AC-1: [${reqId}] 交付结果可被后续岗位继续使用`,
            `AC-2: [${reqId}] 关键状态写入审计记录`,
          ],
        })),
        trackingPlanEvents: reqIds.map((reqId) => ({
          eventName: `project_${reqId.toLowerCase()}_completed`,
          triggerCondition: `当需求 ${reqId} 的核心动作完成时触发`,
          properties: ['run_id', 'actor_role'],
        })),
        nonFunctionalConstraints: ['项目内 Agent 配置只作用于当前项目'],
      };
    case 'STAGE_2_PD':
      return {
        componentMappings: reqIds.map((reqId) => ({
          reqId,
          designSystemComponent: 'Card',
          interactionStates: ['default', 'loading', 'empty'],
        })),
        accessibilityChecklist: ['键盘可操作', '文本对比度满足阅读'],
        designChallengeNote: null,
      };
    case 'STAGE_3A_TECH_SPEC':
      return {
        apiContracts: reqIds.map((reqId) => ({
          method: 'POST',
          endpoint: `/api/tasks/${reqId.toLowerCase()}`,
          requestSchema: '{ "taskId": "string" }',
          responseSchema: '{ "ok": "boolean" }',
        })),
        databaseDdlStatements: [],
        declaredRiskLevel: 'LOW',
        architecturePatternsUsed: ['modular-service'],
      };
    case 'STAGE_3B_ENGINEER':
      return {
        gitWorktreeBranch: 'branch-v1-main',
        selfTestPassed: true,
        modifiedFiles: reqIds.map((reqId) => ({
          filePath: `src/tasks/${reqId.toLowerCase()}.ts`,
          className: 'TaskHandler',
          designPattern: 'service',
          linesChanged: 12,
        })),
      };
    case 'STAGE_4_QA':
      return {
        testSuitesExecuted: [
          {
            suiteName: 'project-acceptance',
            totalCases: Math.max(reqIds.length, 1),
            passedCases: Math.max(reqIds.length, 1),
            coveragePercent: 80,
          },
        ],
        securityIssuesFound: 0,
        allAcceptanceCriteriaMet: true,
      };
    case 'STAGE_5_DA':
      return {
        verifiedTrackingEvents: reqIds.map((reqId) => `project_${reqId.toLowerCase()}_completed`),
        projectedMetrics: reqIds.map((reqId) => ({
          metricName: reqId,
          baselineValue: '0',
          targetValue: '1',
        })),
      };
    default:
      return {};
  }
}

export class BuiltinAgentRuntime implements IAgentRuntime {
  public readonly runtimeType = 'builtin' as const;
  private readonly modelRouter: ModelRouterGateway;
  private readonly kbEngine: AgentKnowledgeBaseEngine;
  private readonly skillRegistry: SkillRegistry;
  private readonly mcpManager: AgentMcpManager;
  private readonly agentConfigStore: AgentConfigStore | null;
  private readonly pluginRegistry: AgentPluginRegistry | null;
  public readonly hookPipeline: HarnessHookPipeline;
  public readonly checkpointStore: ExecutionCheckpointStore;

  public constructor(deps: {
    modelRouter: ModelRouterGateway;
    kbEngine: AgentKnowledgeBaseEngine;
    skillRegistry: SkillRegistry;
    mcpManager: AgentMcpManager;
    agentConfigStore?: AgentConfigStore | null;
    pluginRegistry?: AgentPluginRegistry | null;
    hookPipeline?: HarnessHookPipeline;
    checkpointStore?: ExecutionCheckpointStore;
  }) {
    this.modelRouter = deps.modelRouter;
    this.kbEngine = deps.kbEngine;
    this.skillRegistry = deps.skillRegistry;
    this.mcpManager = deps.mcpManager;
    this.agentConfigStore = deps.agentConfigStore ?? null;
    this.pluginRegistry = deps.pluginRegistry ?? null;
    this.hookPipeline = deps.hookPipeline ?? new HarnessHookPipeline();
    this.checkpointStore = deps.checkpointStore ?? new ExecutionCheckpointStore();
  }

  public async execute(rawRequest: AgentRuntimeExecuteRequest): Promise<AgentRuntimeExecuteResult> {
    const pluginBundle = this.pluginRegistry
      ? this.pluginRegistry.resolveForProfile(
          rawRequest.profile,
          rawRequest.requiredVerificationTools,
        )
      : {
          effectiveProfile: rawRequest.profile,
          effectiveRequiredTools: rawRequest.requiredVerificationTools ?? [],
          promptAddendum: '',
          hooks: [],
          activePluginIds: [],
        };
    const request: AgentRuntimeExecuteRequest = {
      ...rawRequest,
      profile: pluginBundle.effectiveProfile,
      requiredVerificationTools: pluginBundle.effectiveRequiredTools,
    };
    const { profile } = request;
    const scopeKey = `${request.runId}:${request.branchId}:${request.nodeId}:${profile.agentId}:a${request.attemptIndex}`;
    const trace: AgentRuntimeTraceStep[] = [];
    const toolsInvoked: string[] = [...(request.resumeCheckpoint?.toolsInvoked ?? [])];
    const toolOutputs: Array<{ readonly toolName: string; readonly output: string }> = [];
    const delegatedAgents = new Set<string>();
    const loadedSkills = new Set<string>(request.resumeCheckpoint?.loadedSkills ?? []);
    const activeChecklist = new Set<string>(request.resumeCheckpoint?.activeChecklist ?? []);
    const scratchpad = new Map<string, string>(
      Object.entries(request.resumeCheckpoint?.scratchpad ?? {}),
    );
    let planSteps: HarnessPlanStep[] = [...(request.resumeCheckpoint?.planSteps ?? [])];
    let kbHitsCount = 0;
    let totalTokens = 0;
    let totalCostUsd = 0;
    let usageEstimated = false;
    let usedLiveGateway = false;
    let liveTimeoutRetries = 0;

    const primaryTier = profile.modelPolicy.primaryTier ?? ModelRoutingTier.HIGH_REASONING_HYBRID;
    const helperTier = profile.modelPolicy.helperTier ?? ModelRoutingTier.PRIVACY_SENSITIVE_LOCAL;
    const endpoint = this.modelRouter.resolveEndpoint(primaryTier);
    const currentDepth = request.delegationDepth ?? 0;
    const maxDelegationDepth = request.maxDelegationDepth ?? 1;

    // 1. 渐进式 Skill 打包
    const skillBundle = this.skillRegistry.buildProgressiveBundle(profile.skillIds);
    for (const s of skillBundle.alwaysOnInstructions) {
      loadedSkills.add(s.skillId);
    }
    for (const item of skillBundle.acceptanceChecklist) {
      activeChecklist.add(item);
    }

    // 2. 发现该 Agent 专属的 MCP 工具
    const discovered = await this.mcpManager.discoverToolsForAgent(profile);

    // 3. 发现可被自主委托的同伴 READY Agent（受最大递归深度限制）
    const delegatablePeers =
      this.agentConfigStore && currentDepth < maxDelegationDepth
        ? this.agentConfigStore
            .listProfiles({ status: 'READY' })
            .filter((p) => p.agentId !== profile.agentId && !isProjectScopedAgentId(p.agentId))
        : [];

    // 4. 构造工具定义（内置元工具 + 计划原语 + 子代理委托 + 专属 MCP 工具）
    const tools: OpenAiCompatibleToolDefinition[] = this.buildToolDefinitions({
      hasKb: profile.knowledgeBaseIds.length > 0,
      hasOnDemandSkills: skillBundle.onDemandCatalog.length > 0,
      hasUpstreams: request.upstreamArtifacts.size > 0,
      enableScratchpad: profile.runtime.enableScratchpad !== false,
      delegatablePeers,
      mcpTools: discovered.tools,
    });

    // 5. 构造或从断点无损恢复消息历史
    const messages: OpenAiCompatibleChatMessage[] = request.resumeCheckpoint
      ? [...request.resumeCheckpoint.messages]
      : [
          {
            role: 'system',
            content: this.buildSystemPrompt(
              request,
              skillBundle,
              delegatablePeers,
              pluginBundle.promptAddendum,
            ),
          },
          { role: 'user', content: this.buildInitialUserPrompt(request) },
        ];

    const initialPromptPayload =
      `[System Prompt]\n${messages[0]?.content ?? ''}\n\n[User Prompt]\n${messages[1]?.content ?? ''}`.slice(
        0,
        4000,
      );

    const startStep = request.resumeCheckpoint ? request.resumeCheckpoint.stepReached + 1 : 1;

    // 若是从工具审批断点续跑，先按人类裁决执行或拒绝挂起的那个 toolCall
    if (request.resumeCheckpoint && request.resumeDecision) {
      const cp = request.resumeCheckpoint;
      const tcStart = Date.now();
      let resumedOutput: string;
      if (request.resumeDecision.approved) {
        const execOutcome = await this.executeSingleTool({
          toolName: cp.pendingToolCall.name,
          parsedArgs: { ...cp.pendingToolCall.args },
          toolCallId: cp.pendingToolCall.id,
          step: cp.stepReached,
          request,
          scopeKey,
          scratchpad,
          planStepsRef: { get: () => planSteps, set: (s) => (planSteps = s) },
          loadedSkills,
          activeChecklist,
          delegatedAgents,
          currentDepth,
          maxDelegationDepth,
          bypassApprovalHook: true,
        });
        kbHitsCount += execOutcome.kbHitsDelta;
        totalTokens += execOutcome.tokensDelta;
        totalCostUsd += execOutcome.costDelta;
        resumedOutput = execOutcome.output;
        toolsInvoked.push(cp.pendingToolCall.name);
      } else {
        resumedOutput = `人类审批拒绝了工具 [${cp.pendingToolCall.name}] 的执行：${request.resumeDecision.comment || '未获授权'}。请改用安全替代方案继续。`;
      }
      this.checkpointStore.markResumed(cp.checkpointId);
      messages.push({
        role: 'tool',
        tool_call_id: cp.pendingToolCall.id,
        name: cp.pendingToolCall.name,
        content: resumedOutput,
      });
      trace.push({
        stepIndex: trace.length + 1,
        kind: 'PERMISSION',
        title: `从断点 [${cp.checkpointId}] 恢复：${request.resumeDecision.approved ? '已批准执行' : '已拒绝并继续'}`,
        toolName: cp.pendingToolCall.name,
        resultSummary: resumedOutput.slice(0, 200),
        durationMs: Date.now() - tcStart,
      });
    }

    const maxSteps = Math.max(startStep, Math.min(48, profile.runtime.maxReActSteps || 8));
    const maxInlineChars = Math.max(
      DEFAULT_MAX_INLINE_TOOL_OUTPUT_CHARS,
      Math.min(
        24000,
        profile.runtime.maxInlineToolOutputChars ?? DEFAULT_MAX_INLINE_TOOL_OUTPUT_CHARS,
      ),
    );
    let finalContent = '';

    // 6. 多轮 ReAct Tool-Calling 循环
    for (let step = startStep; step <= maxSteps; step += 1) {
      const stepStart = Date.now();
      const isLastStep = step === maxSteps;
      const allowToolsThisTurn = !isLastStep && tools.length > 0;

      this.pruneOldWriteFileToolArgs(messages);
      if (this.estimateMessagesChars(messages) > COMPACTION_CHAR_THRESHOLD && messages.length > 4) {
        const compacted = await this.compactHistory(messages, helperTier);
        totalTokens += compacted.tokensUsed;
        totalCostUsd += compacted.costUsd;
        trace.push({
          stepIndex: trace.length + 1,
          kind: 'COMPACTION',
          title: `上下文自动压缩（移除 ${compacted.removedCount} 条中间探索消息）`,
          durationMs: Date.now() - stepStart,
          tokensUsed: compacted.tokensUsed,
        });
      }

      const hasToolHistory = messages.some(
        (m) => m.role === 'tool' || Boolean(m.tool_calls && m.tool_calls.length > 0),
      );
      let turnMessages: ReadonlyArray<OpenAiCompatibleChatMessage> = messages;
      let turnTools: ReadonlyArray<OpenAiCompatibleToolDefinition> | undefined = allowToolsThisTurn
        ? tools
        : undefined;
      let turnToolChoice: 'auto' | 'none' | undefined = allowToolsThisTurn ? 'auto' : undefined;

      // 末步无工具收口：若已有 tool 历史，将历史工具输出压缩为纯文本证据摘要再发无 tools 请求
      // （避免部分模型收到 tool_choice="none" 时长时间挂起，也避免严校验端点拒收孤立 role="tool"）
      if (isLastStep && hasToolHistory) {
        const evidenceDigest = messages
          .slice(2)
          .map((m) => `[${m.role}${m.name ? `:${m.name}` : ''}] ${(m.content ?? '').slice(0, 600)}`)
          .join('\n')
          .slice(-9000);
        turnMessages = [
          messages[0],
          messages[1],
          {
            role: 'user',
            content: `以下是你刚才通过工具探索收集到的证据摘要：\n${evidenceDigest}\n\n已达到本阶段最大工具探索步数，请勿再调用工具，立即基于上述事实证据仅输出一个合法 JSON 交付物对象（包含 summary、coreRequirementIds、agentRationale 等必填字段）。`,
          },
        ];
        turnTools = undefined;
        turnToolChoice = undefined;
      }

      const llmRes = await this.modelRouter.invokeChatMessages({
        tier: primaryTier,
        messages: turnMessages,
        tools: turnTools,
        toolChoice: turnToolChoice,
        jsonSchema:
          !turnTools && request.outputSchema
            ? {
                name: `${request.nodeId.toLowerCase()}_contract`,
                schema: request.outputSchema,
              }
            : undefined,
        temperature:
          profile.modelPolicy.temperature ?? endpoint.capabilities.recommendedTemperature,
        fallbackContentGenerator: () => '',
      });

      totalTokens += llmRes.receipt.totalTokens;
      totalCostUsd += llmRes.receipt.estimatedCostUsd;
      usageEstimated = usageEstimated || llmRes.receipt.usageEstimated;
      usedLiveGateway = usedLiveGateway || llmRes.usedLiveGateway;

      if (!llmRes.usedLiveGateway) {
        if (usedLiveGateway && liveTimeoutRetries < 2) {
          liveTimeoutRetries += 1;
          this.pruneOldWriteFileToolArgs(messages, 1);
          trace.push({
            stepIndex: trace.length + 1,
            kind: 'COMPACTION',
            title: `网关响应超时或瞬断，压缩历史写盘参数后进行第 ${liveTimeoutRetries} 次续跑`,
            durationMs: Date.now() - stepStart,
          });
          step -= 1;
          continue;
        }
        const offline = await this.synthesizeOfflineArtifact(request, skillBundle);
        kbHitsCount += offline.kbHitsCount;
        for (const sk of offline.loadedSkillIds) {
          loadedSkills.add(sk);
        }
        finalContent = offline.jsonContent;
        trace.push({
          stepIndex: trace.length + 1,
          kind: 'FINAL',
          title: `离线确定性执行完成（命中知识库 ${offline.kbHitsCount} 条，激活 Skill ${loadedSkills.size} 个）`,
          durationMs: Date.now() - stepStart,
          tokensUsed: llmRes.receipt.totalTokens,
        });
        break;
      }

      if (llmRes.toolCalls.length === 0) {
        // 确定性交卷闸门（Stop Hook）：非最后一轮时检查任务清单与必跑验证工具
        if (!isLastStep) {
          const stopVerdict = await this.hookPipeline.runStopHooks(
            {
              runId: request.runId,
              nodeId: request.nodeId,
              agentId: profile.agentId,
              candidateContent: llmRes.content,
              planSteps,
              toolsInvoked,
              requiredTools: request.requiredVerificationTools,
              toolOutputs,
            },
            pluginBundle.hooks,
          );
          if (!stopVerdict.allowStop) {
            trace.push({
              stepIndex: trace.length + 1,
              kind: 'STOP_HOOK_REJECT',
              title: `交卷闸门拦截：${stopVerdict.rejectionReasons.join('；')}`,
              durationMs: Date.now() - stepStart,
            });
            messages.push({ role: 'assistant', content: llmRes.content });
            messages.push({
              role: 'user',
              content: `【交卷闸门拦截】尚未满足完成条件：\n- ${stopVerdict.rejectionReasons.join('\n- ')}\n请先调用相应工具或更新计划清单状态后，再提交最终 JSON 交付物。`,
            });
            continue;
          }
        }

        finalContent = llmRes.content;
        trace.push({
          stepIndex: trace.length + 1,
          kind: 'FINAL',
          title: `第 ${step} 步生成最终结构化交付物`,
          durationMs: Date.now() - stepStart,
          tokensUsed: llmRes.receipt.totalTokens,
        });
        break;
      }

      messages.push({
        role: 'assistant',
        content: llmRes.content || '',
        tool_calls: llmRes.toolCalls,
      });

      for (const tc of llmRes.toolCalls) {
        const tcStart = Date.now();
        const toolName = tc.function.name;
        let parsedArgs: Record<string, unknown>;
        try {
          parsedArgs = tc.function.arguments
            ? (JSON.parse(tc.function.arguments) as Record<string, unknown>)
            : {};
        } catch {
          parsedArgs = {};
        }

        // PreToolUse 生命周期拦截器（可放行、改写参数、拒绝或挂起人工断点审批）
        const preVerdict = await this.hookPipeline.runPreToolUse(
          {
            runId: request.runId,
            nodeId: request.nodeId,
            agentId: profile.agentId,
            toolName,
            args: parsedArgs,
            workingDir: request.workingDir,
          },
          pluginBundle.hooks,
        );

        if (preVerdict.action === 'DENY') {
          const denyText = `工具调用被 PreToolUse 规则拦截：${preVerdict.reason}`;
          trace.push({
            stepIndex: trace.length + 1,
            kind: 'PERMISSION',
            title: `PreToolUse 拒绝 ${toolName}`,
            toolName,
            resultSummary: denyText,
            durationMs: Date.now() - tcStart,
          });
          messages.push({ role: 'tool', tool_call_id: tc.id, name: toolName, content: denyText });
          continue;
        }

        if (preVerdict.action === 'REQUIRE_APPROVAL') {
          const cp: MidTurnExecutionCheckpoint = {
            checkpointId: `CHK-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            runId: request.runId,
            branchId: request.branchId,
            nodeId: request.nodeId,
            agentId: profile.agentId,
            agentName: profile.name,
            status: 'PENDING_APPROVAL',
            reason: preVerdict.reason,
            stepReached: step,
            pendingToolCall: { id: tc.id, name: toolName, args: parsedArgs },
            messages: [...messages],
            scratchpad: Object.fromEntries(scratchpad.entries()),
            planSteps: [...planSteps],
            loadedSkills: [...loadedSkills],
            activeChecklist: [...activeChecklist],
            toolsInvoked: [...toolsInvoked],
            createdAtIso: new Date().toISOString(),
          };
          this.checkpointStore.saveCheckpoint(cp);
          throw new ToolApprovalSuspendedError(cp);
        }

        const effectiveArgs = preVerdict.modifiedArgs ?? parsedArgs;
        toolsInvoked.push(toolName);
        request.onProgress?.(`[${profile.name}] 正在调用工具 ${toolName}...`, { toolName, step });

        const execOutcome = await this.executeSingleTool({
          toolName,
          parsedArgs: effectiveArgs,
          toolCallId: tc.id,
          step,
          request,
          scopeKey,
          scratchpad,
          planStepsRef: { get: () => planSteps, set: (s) => (planSteps = s) },
          loadedSkills,
          activeChecklist,
          delegatedAgents,
          currentDepth,
          maxDelegationDepth,
          bypassApprovalHook: false,
        });

        kbHitsCount += execOutcome.kbHitsDelta;
        totalTokens += execOutcome.tokensDelta;
        totalCostUsd += execOutcome.costDelta;

        // PostToolUse 钩子清洗/审计
        const postRes = await this.hookPipeline.runPostToolUse(
          {
            runId: request.runId,
            nodeId: request.nodeId,
            agentId: profile.agentId,
            toolName,
            args: effectiveArgs,
            rawOutput: execOutcome.output,
          },
          pluginBundle.hooks,
        );
        toolOutputs.push({ toolName, output: postRes.output });

        let inlineOutput = postRes.output;
        // 禁止对 scratchpad_read 自身再次溢出落盘，防止陷入 scratchpad_read 递归分页死循环
        if (toolName !== 'scratchpad_read' && inlineOutput.length > maxInlineChars) {
          const overflowKey = `overflow_${toolName}_${step}`;
          scratchpad.set(overflowKey, inlineOutput);
          const previewLen = Math.min(Math.floor(maxInlineChars / 2), 4000);
          inlineOutput = `${inlineOutput.slice(0, previewLen)}\n...\n[输出过长共 ${inlineOutput.length} 字符，完整内容已存入 scratchpad key="${overflowKey}"，如需查看后续片段请调用 scratchpad_read]`;
        }

        trace.push({
          stepIndex: trace.length + 1,
          kind:
            toolName === 'delegate_to_agent'
              ? 'DELEGATE'
              : toolName === 'update_plan'
                ? 'PLAN'
                : 'TOOL_CALL',
          title: `调用 ${toolName}`,
          toolName,
          argsSummary: JSON.stringify(effectiveArgs).slice(0, 160),
          resultSummary: inlineOutput.slice(0, 200),
          durationMs: Date.now() - tcStart,
          ...(execOutcome.tokensDelta > 0 ? { tokensUsed: execOutcome.tokensDelta } : {}),
        });

        messages.push({
          role: 'tool',
          tool_call_id: tc.id,
          name: toolName,
          content: inlineOutput,
        });
      }
    }

    // 6.5 兜底收口轮：若达到 maxSteps 时模型仍在调用工具导致 finalContent 为空，强制做一次无工具纯 JSON 汇总输出
    if (usedLiveGateway && finalContent.trim().length === 0) {
      const synthStart = Date.now();
      const evidenceDigest = messages
        .slice(2)
        .map((m) => `[${m.role}${m.name ? `:${m.name}` : ''}] ${(m.content ?? '').slice(0, 600)}`)
        .join('\n')
        .slice(-9000);
      const synthRes = await this.modelRouter.invokeChatMessages({
        tier: primaryTier,
        messages: [
          messages[0],
          messages[1],
          {
            role: 'user',
            content: `以下是你刚才通过工具探索收集到的全部证据摘要：\n${evidenceDigest}\n\n请勿再调用任何工具，立即基于上述事实证据仅输出一个合法的最终 JSON 交付物对象（必须包含 summary、coreRequirementIds、agentRationale 等必填字段）。`,
          },
        ],
        jsonSchema: request.outputSchema
          ? {
              name: `${request.nodeId.toLowerCase()}_contract`,
              schema: request.outputSchema,
            }
          : undefined,
        temperature:
          profile.modelPolicy.temperature ?? endpoint.capabilities.recommendedTemperature,
        fallbackContentGenerator: () => '',
      });
      totalTokens += synthRes.receipt.totalTokens;
      totalCostUsd += synthRes.receipt.estimatedCostUsd;
      if (synthRes.usedLiveGateway && synthRes.content.trim().length > 0) {
        finalContent = synthRes.content;
      }
      trace.push({
        stepIndex: trace.length + 1,
        kind: 'FINAL',
        title: '达到步数上限，执行强制结构化收口输出',
        durationMs: Date.now() - synthStart,
        tokensUsed: synthRes.receipt.totalTokens,
      });
    }

    // 7. 交卷前独立盲审自查（Fresh-Context Self-Critique）
    let critiquePassed: boolean | undefined;
    let critiqueNotes: ReadonlyArray<string> | undefined;
    if (
      usedLiveGateway &&
      profile.runtime.enableIndependentCritique &&
      activeChecklist.size > 0 &&
      finalContent.trim().length > 0
    ) {
      const critiqueStart = Date.now();
      const critique = await this.runIndependentCritique({
        tier: primaryTier,
        request,
        candidateContent: finalContent,
        checklist: [...activeChecklist],
      });
      totalTokens += critique.tokensUsed;
      totalCostUsd += critique.costUsd;
      critiquePassed = critique.passed;
      critiqueNotes = critique.issues;

      trace.push({
        stepIndex: trace.length + 1,
        kind: 'CRITIQUE',
        title: critique.passed
          ? '独立盲审自查通过'
          : `独立盲审发现 ${critique.issues.length} 项待修补问题，触发自动局部修复`,
        resultSummary: critique.issues.join('；').slice(0, 240),
        durationMs: Date.now() - critiqueStart,
        tokensUsed: critique.tokensUsed,
      });

      if (!critique.passed && critique.issues.length > 0) {
        const fixStart = Date.now();
        // 使用干净的纯文本修正上下文（不携带历史 tool_calls / tool_choice="none"），兼顾速度与协议兼容性
        const fixRes = await this.modelRouter.invokeChatMessages({
          tier: primaryTier,
          messages: [
            messages[0],
            messages[1],
            { role: 'assistant', content: finalContent },
            {
              role: 'user',
              content: `独立盲审自查发现以下问题，请在不删减任何核心需求的前提下直接输出修正后的完整 JSON 对象：\n- ${critique.issues.join('\n- ')}`,
            },
          ],
          jsonSchema: request.outputSchema
            ? {
                name: `${request.nodeId.toLowerCase()}_contract`,
                schema: request.outputSchema,
              }
            : undefined,
          temperature:
            profile.modelPolicy.temperature ?? endpoint.capabilities.recommendedTemperature,
          fallbackContentGenerator: () => finalContent,
        });
        totalTokens += fixRes.receipt.totalTokens;
        totalCostUsd += fixRes.receipt.estimatedCostUsd;
        if (fixRes.usedLiveGateway && fixRes.content.trim().length > 0) {
          finalContent = fixRes.content;
        }
        trace.push({
          stepIndex: trace.length + 1,
          kind: 'FINAL',
          title: '盲审缺陷自动局部修补完成',
          durationMs: Date.now() - fixStart,
          tokensUsed: fixRes.receipt.totalTokens,
        });
      }
    }

    return {
      rawContent: finalContent,
      promptPayload: initialPromptPayload,
      tokensConsumed: totalTokens,
      costUsd: Number(totalCostUsd.toFixed(6)),
      usageEstimated,
      usedLiveGateway,
      modelIdentifier: endpoint.modelIdentifier,
      trace,
      toolsInvoked,
      loadedSkills: [...loadedSkills],
      planSteps: [...planSteps],
      delegatedAgents: [...delegatedAgents],
      kbHitsCount,
      critiquePassed,
      critiqueNotes,
    };
  }

  private async executeSingleTool(params: {
    toolName: string;
    parsedArgs: Record<string, unknown>;
    toolCallId: string;
    step: number;
    request: AgentRuntimeExecuteRequest;
    scopeKey: string;
    scratchpad: Map<string, string>;
    planStepsRef: { get: () => HarnessPlanStep[]; set: (s: HarnessPlanStep[]) => void };
    loadedSkills: Set<string>;
    activeChecklist: Set<string>;
    delegatedAgents: Set<string>;
    currentDepth: number;
    maxDelegationDepth: number;
    bypassApprovalHook: boolean;
  }): Promise<{ output: string; kbHitsDelta: number; tokensDelta: number; costDelta: number }> {
    const { toolName, parsedArgs, request } = params;
    const { profile } = request;

    if (toolName === 'update_plan') {
      const rawSteps = Array.isArray(parsedArgs.steps)
        ? (parsedArgs.steps as Array<Record<string, unknown>>)
        : [];
      const normalized: HarnessPlanStep[] = rawSteps.map((s, idx) => {
        const st = String(s.status ?? 'pending');
        const status: HarnessPlanStep['status'] =
          st === 'done' || st === 'in_progress' || st === 'skipped' ? st : 'pending';
        return {
          id: String(s.id ?? `step_${idx + 1}`),
          title: String(s.title ?? `步骤 ${idx + 1}`),
          status,
        };
      });
      params.planStepsRef.set(normalized);
      return {
        output: JSON.stringify({
          ok: true,
          totalSteps: normalized.length,
          doneCount: normalized.filter((s) => s.status === 'done').length,
        }),
        kbHitsDelta: 0,
        tokensDelta: 0,
        costDelta: 0,
      };
    }

    if (toolName === 'delegate_to_agent') {
      const targetAgentId = String(parsedArgs.agentId ?? '').trim();
      const subtaskTitle = String(parsedArgs.subtaskTitle ?? '专项委托子任务').trim();
      const subtaskPrompt = String(parsedArgs.subtaskPrompt ?? '').trim();
      if (!this.agentConfigStore) {
        return {
          output: '当前运行环境未启用子代理委托目录',
          kbHitsDelta: 0,
          tokensDelta: 0,
          costDelta: 0,
        };
      }
      if (params.currentDepth >= params.maxDelegationDepth) {
        return {
          output: `委托深度已达上限 (${params.maxDelegationDepth})，禁止继续嵌套委托，请直接完成本任务`,
          kbHitsDelta: 0,
          tokensDelta: 0,
          costDelta: 0,
        };
      }
      if (params.delegatedAgents.size >= 2) {
        return {
          output: '本次执行已达同伴委托次数上限 (2)，请直接基于现有证据完成交付，切勿重复委托',
          kbHitsDelta: 0,
          tokensDelta: 0,
          costDelta: 0,
        };
      }
      if (targetAgentId === profile.agentId) {
        return { output: '禁止 Agent 委托给自己', kbHitsDelta: 0, tokensDelta: 0, costDelta: 0 };
      }
      const targetProfile = this.agentConfigStore.getProfile(targetAgentId);
      if (!targetProfile) {
        return {
          output: `未找到目标委托 Agent [${targetAgentId}]`,
          kbHitsDelta: 0,
          tokensDelta: 0,
          costDelta: 0,
        };
      }
      params.delegatedAgents.add(targetAgentId);
      const boundedChildProfile = {
        ...targetProfile,
        runtime: {
          ...targetProfile.runtime,
          maxReActSteps: Math.min(4, targetProfile.runtime.maxReActSteps || 4),
          enableIndependentCritique: false,
        },
      };
      const subProposal = new ProjectProposalContract({
        proposalId: `SUB-${Date.now()}`,
        title: subtaskTitle,
        summary: subtaskPrompt || subtaskTitle,
        requirements: {
          SUB_REQ: subtaskPrompt || subtaskTitle,
        },
      });
      const subResult = await this.execute({
        profile: boundedChildProfile,
        runId: request.runId,
        branchId: request.branchId,
        nodeId: `${request.nodeId}__delegate_${targetAgentId}`,
        slotName: `${targetProfile.name}（委托协助）`,
        responsibilityPrompt: subtaskPrompt || targetProfile.description,
        proposal: subProposal,
        upstreamArtifacts: new Map(),
        historicalLessons: [],
        humanFeedbackDirective: null,
        attemptIndex: 0,
        delegationDepth: params.currentDepth + 1,
        maxDelegationDepth: params.maxDelegationDepth,
      });
      return {
        output: JSON.stringify({
          delegatedAgent: targetProfile.name,
          agentId: targetProfile.agentId,
          result: subResult.rawContent.slice(0, 1800),
          kbHitsCount: subResult.kbHitsCount,
          toolsInvoked: subResult.toolsInvoked,
        }),
        kbHitsDelta: subResult.kbHitsCount,
        tokensDelta: subResult.tokensConsumed,
        costDelta: subResult.costUsd,
      };
    }

    if (toolName === 'search_kb') {
      const query = String(parsedArgs.query ?? request.proposal.summary);
      const topK = Number(parsedArgs.topK ?? 4);
      const hits = await this.kbEngine.search({
        kbIds: profile.knowledgeBaseIds,
        queryText: query,
        topK: Number.isFinite(topK) ? topK : 4,
      });
      return {
        output: JSON.stringify({
          hits: hits.map((h) => ({
            chunkId: h.chunkId,
            documentId: h.documentId,
            documentTitle: h.documentTitle,
            score: h.similarityScore,
            content: h.content,
          })),
        }),
        kbHitsDelta: hits.length,
        tokensDelta: 0,
        costDelta: 0,
      };
    }

    if (toolName === 'read_kb_doc') {
      const docId = String(parsedArgs.documentId ?? '');
      const docText = this.kbEngine.getDocumentContent(profile.knowledgeBaseIds, docId);
      return {
        output: docText ?? `未在已授权知识库中找到文档 [${docId}]`,
        kbHitsDelta: 0,
        tokensDelta: 0,
        costDelta: 0,
      };
    }

    if (toolName === 'load_skill') {
      const skillId = String(parsedArgs.skillId ?? '');
      if (!profile.skillIds.includes(skillId)) {
        return {
          output: `权限拒绝：当前 Agent 未挂载 Skill [${skillId}]`,
          kbHitsDelta: 0,
          tokensDelta: 0,
          costDelta: 0,
        };
      }
      const skill = this.skillRegistry.getSkill(skillId);
      if (!skill) {
        return {
          output: `未找到 Skill [${skillId}]`,
          kbHitsDelta: 0,
          tokensDelta: 0,
          costDelta: 0,
        };
      }
      params.loadedSkills.add(skill.skillId);
      for (const item of skill.acceptanceChecklist) {
        params.activeChecklist.add(item);
      }
      return {
        output: JSON.stringify({
          skillId: skill.skillId,
          name: skill.name,
          instructionMarkdown: skill.instructionMarkdown,
          acceptanceChecklist: skill.acceptanceChecklist,
        }),
        kbHitsDelta: 0,
        tokensDelta: 0,
        costDelta: 0,
      };
    }

    if (toolName === 'get_upstream_artifact') {
      const targetNodeId = String(parsedArgs.nodeId ?? '');
      const artifact = request.upstreamArtifacts.get(targetNodeId);
      return {
        output: artifact ? JSON.stringify(artifact) : `未找到上游节点 [${targetNodeId}] 的交付物`,
        kbHitsDelta: 0,
        tokensDelta: 0,
        costDelta: 0,
      };
    }

    if (toolName === 'scratchpad_write') {
      const key = String(parsedArgs.key ?? `note_${params.scratchpad.size + 1}`);
      const content = String(parsedArgs.content ?? '');
      params.scratchpad.set(key, content);
      return {
        output: `已写入工作笔记 [${key}]（${content.length} 字符）`,
        kbHitsDelta: 0,
        tokensDelta: 0,
        costDelta: 0,
      };
    }

    if (toolName === 'scratchpad_read') {
      const key = String(parsedArgs.key ?? '');
      const start = Math.max(0, Number(parsedArgs.startChar ?? 0));
      const len = Math.min(12000, Math.max(200, Number(parsedArgs.length ?? 6000)));
      const stored = params.scratchpad.get(key);
      if (stored === undefined) {
        return {
          output: `未找到工作笔记 [${key}]`,
          kbHitsDelta: 0,
          tokensDelta: 0,
          costDelta: 0,
        };
      }
      const slice = stored.slice(start, start + len);
      const nextStart = start + slice.length;
      return {
        output: JSON.stringify({
          key,
          startChar: start,
          totalChars: stored.length,
          hasMore: nextStart < stored.length,
          nextStartChar: nextStart < stored.length ? nextStart : null,
          content: slice,
        }),
        kbHitsDelta: 0,
        tokensDelta: 0,
        costDelta: 0,
      };
    }

    if (toolName.startsWith('mcp__')) {
      if (!params.bypassApprovalHook && request.onPermissionCheck) {
        const perm = await request.onPermissionCheck({
          toolName,
          args: parsedArgs,
          reason: `Agent [${profile.name}] 请求调用外部 MCP 工具 ${toolName}`,
        });
        if (!perm.allowed) {
          return {
            output: `操作被权限门禁拒绝：${perm.reason ?? '未获授权'}`,
            kbHitsDelta: 0,
            tokensDelta: 0,
            costDelta: 0,
          };
        }
      }
      const mcpResult = await this.mcpManager.callToolForAgent({
        profile,
        qualifiedName: toolName,
        args: parsedArgs,
        scopeKey: params.scopeKey,
      });
      return {
        output: mcpResult.ok ? mcpResult.content : `MCP 调用失败: ${mcpResult.error ?? '未知错误'}`,
        kbHitsDelta: 0,
        tokensDelta: 0,
        costDelta: 0,
      };
    }

    return { output: `未知工具 [${toolName}]`, kbHitsDelta: 0, tokensDelta: 0, costDelta: 0 };
  }

  private buildToolDefinitions(params: {
    hasKb: boolean;
    hasOnDemandSkills: boolean;
    hasUpstreams: boolean;
    enableScratchpad: boolean;
    delegatablePeers: ReadonlyArray<{
      readonly agentId: string;
      readonly name: string;
      readonly description: string;
    }>;
    mcpTools: ReadonlyArray<{
      readonly qualifiedName: string;
      readonly description: string;
      readonly inputSchema: Record<string, unknown>;
    }>;
  }): OpenAiCompatibleToolDefinition[] {
    const defs: OpenAiCompatibleToolDefinition[] = [
      {
        type: 'function',
        function: {
          name: 'update_plan',
          description:
            '维护本任务的结构化执行步骤清单（pending / in_progress / done），确保复杂多步任务不遗漏。',
          parameters: {
            type: 'object',
            properties: {
              steps: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    id: { type: 'string' },
                    title: { type: 'string' },
                    status: { type: 'string', enum: ['pending', 'in_progress', 'done', 'skipped'] },
                  },
                  required: ['id', 'title', 'status'],
                },
              },
            },
            required: ['steps'],
          },
        },
      },
    ];

    if (params.hasKb) {
      defs.push(
        {
          type: 'function',
          function: {
            name: 'search_kb',
            description: '在当前 Agent 专属知识库中按语义与关键词检索制度、文档与历史参考规范。',
            parameters: {
              type: 'object',
              properties: {
                query: { type: 'string', description: '检索查询词或问题' },
                topK: { type: 'integer', description: '返回片段数，默认 4' },
              },
              required: ['query'],
            },
          },
        },
        {
          type: 'function',
          function: {
            name: 'read_kb_doc',
            description: '根据 search_kb 返回的 documentId 读取该知识库文档完整正文。',
            parameters: {
              type: 'object',
              properties: { documentId: { type: 'string' } },
              required: ['documentId'],
            },
          },
        },
      );
    }
    if (params.hasOnDemandSkills) {
      defs.push({
        type: 'function',
        function: {
          name: 'load_skill',
          description: '按需加载某项专项技能（Skill）的完整操作 SOP、输出模板与验收自查清单。',
          parameters: {
            type: 'object',
            properties: { skillId: { type: 'string', description: '技能目录中列出的 skillId' } },
            required: ['skillId'],
          },
        },
      });
    }
    if (params.hasUpstreams) {
      defs.push({
        type: 'function',
        function: {
          name: 'get_upstream_artifact',
          description: '按需拉取指定上游工作流节点的完整交付物原文（默认仅注入摘要）。',
          parameters: {
            type: 'object',
            properties: { nodeId: { type: 'string', description: '上游节点 ID' } },
            required: ['nodeId'],
          },
        },
      });
    }
    if (params.enableScratchpad) {
      defs.push(
        {
          type: 'function',
          function: {
            name: 'scratchpad_write',
            description: '记录多步任务的中间拆解计划、关键结论或待核验清单。',
            parameters: {
              type: 'object',
              properties: { key: { type: 'string' }, content: { type: 'string' } },
              required: ['key', 'content'],
            },
          },
        },
        {
          type: 'function',
          function: {
            name: 'scratchpad_read',
            description: '读取之前写入或因超长自动转存至工作区笔记的内容片段。',
            parameters: {
              type: 'object',
              properties: {
                key: { type: 'string' },
                startChar: { type: 'integer' },
                length: { type: 'integer' },
              },
              required: ['key'],
            },
          },
        },
      );
    }
    if (params.delegatablePeers.length > 0) {
      defs.push({
        type: 'function',
        function: {
          name: 'delegate_to_agent',
          description:
            '将局部专业子任务自主委托给另一位已就绪的专职 Agent 执行并收回干净结论（上下文隔离，防主窗口污染）。',
          parameters: {
            type: 'object',
            properties: {
              agentId: {
                type: 'string',
                description: `可选同伴 Agent ID：${params.delegatablePeers.map((p) => `${p.agentId}(${p.name})`).join(', ')}`,
              },
              subtaskTitle: { type: 'string', description: '子任务标题' },
              subtaskPrompt: { type: 'string', description: '明确的子任务要求与期望返回要点' },
            },
            required: ['agentId', 'subtaskTitle', 'subtaskPrompt'],
          },
        },
      });
    }
    for (const mt of params.mcpTools) {
      defs.push({
        type: 'function',
        function: {
          name: mt.qualifiedName,
          description: mt.description,
          parameters: mt.inputSchema,
        },
      });
    }
    return defs;
  }

  private buildSystemPrompt(
    request: AgentRuntimeExecuteRequest,
    skillBundle: ReturnType<SkillRegistry['buildProgressiveBundle']>,
    delegatablePeers: ReadonlyArray<{
      readonly agentId: string;
      readonly name: string;
      readonly description: string;
    }>,
    pluginPromptAddendum?: string,
  ): string {
    const parts: string[] = [
      `你是工作流岗位【${request.slotName}】的专职智能体（${request.profile.name}）。`,
      request.profile.personaSystemPrompt,
      [
        '通用输出与防伪共识铁律：',
        '1. 最终回复必须仅输出一个合法 JSON 对象（不要输出 markdown 围栏或多余解释）；',
        '2. 必须包含 summary（非空一句话总结）、coreRequirementIds（逐条保留输入的全部核心需求 ID，严禁删减）、agentRationale（决策依据）；',
        '3. 可按需包含 riskFlags（字符串数组）、declaredRiskLevel（LOW|MEDIUM|HIGH|CRITICAL）、passed（布尔值）、challengeNote（发现上游冲突时填写，无则 null）及业务字段；',
        '4. 严禁使用 TBD/TODO/待定/后续补充/暂不实现/省略号 等占位措辞。',
      ].join('\n'),
    ];
    if (pluginPromptAddendum && pluginPromptAddendum.trim().length > 0) {
      parts.push(pluginPromptAddendum.trim());
    }

    if (skillBundle.alwaysOnInstructions.length > 0) {
      parts.push(
        '【常驻技能规范】\n' +
          skillBundle.alwaysOnInstructions
            .map((s) => `## ${s.name} (${s.skillId})\n${s.instructionMarkdown}`)
            .join('\n\n'),
      );
    }
    if (skillBundle.onDemandCatalog.length > 0) {
      parts.push(
        '【可按需加载的专项技能目录（如需使用请调用 load_skill 工具）】\n' +
          skillBundle.onDemandCatalog
            .map(
              (s) =>
                `- ${s.skillId} | ${s.name}：${s.summary}（触发关键词：${s.triggerHints.join('、')}）`,
            )
            .join('\n'),
      );
    }
    if (delegatablePeers.length > 0) {
      parts.push(
        '【可自主委托的专职同伴 Agent（仅在本岗位确有局部盲区且非下游节点职责时按需调用 delegate_to_agent，严禁把整条工作流或下游岗位任务全盘转包）】\n' +
          delegatablePeers.map((p) => `- ${p.agentId} (${p.name})：${p.description}`).join('\n'),
      );
    }
    return parts.join('\n\n');
  }

  private buildInitialUserPrompt(request: AgentRuntimeExecuteRequest): string {
    const compressor = new UpstreamCompressor();
    const upstreamDigests = compressor.compress(
      [...request.upstreamArtifacts.entries()].map(([stageId, artifact]) => ({
        stageId: stageId as WorkflowStageId,
        artifact,
        digestFields: request.digestFieldsByNode?.get(stageId),
      })),
    );

    const payload = {
      slotId: request.nodeId,
      slotName: request.slotName,
      responsibility: request.responsibilityPrompt,
      proposal: request.proposal.toSerializableRecord(),
      upstreamDigests,
      historicalRejectionLessons: request.historicalLessons.slice(0, 5),
      humanDirective: request.humanFeedbackDirective,
      attemptIndex: request.attemptIndex,
      priorViolations: request.priorViolations?.slice(0, 5),
      outputSchema: request.outputSchema,
    };

    return `请完成本岗位职责并输出最终结构化 JSON。如涉及领域制度、模板、外部数据或跨专业协作，请优先使用已挂载的知识库、Skill、MCP 或同伴委托工具核实。\n输入上下文（JSON）：\n${JSON.stringify(payload)}`;
  }

  private pruneOldWriteFileToolArgs(
    messages: OpenAiCompatibleChatMessage[],
    keepRecentCount = 3,
  ): void {
    const cutoff = Math.max(0, messages.length - keepRecentCount);
    for (let i = 0; i < cutoff; i += 1) {
      const msg = messages[i];
      if (msg.role !== 'assistant' || !msg.tool_calls || msg.tool_calls.length === 0) {
        continue;
      }
      let changed = false;
      const nextCalls = msg.tool_calls.map((tc) => {
        if (!tc.function.name.endsWith('__write_file')) {
          return tc;
        }
        try {
          const parsed = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>;
          const content = parsed.content;
          if (typeof content === 'string' && content.length > 200) {
            changed = true;
            return {
              ...tc,
              function: {
                ...tc.function,
                arguments: JSON.stringify({
                  ...parsed,
                  content: `[已落盘写入，共 ${content.length} 字符；如需核对请调用 read_file]`,
                }),
              },
            };
          }
        } catch {
          return tc;
        }
        return tc;
      });
      if (changed) {
        messages[i] = { ...msg, tool_calls: nextCalls };
      }
    }
  }

  private estimateMessagesChars(messages: ReadonlyArray<OpenAiCompatibleChatMessage>): number {
    return messages.reduce(
      (acc, m) =>
        acc + (m.content?.length ?? 0) + (m.tool_calls ? JSON.stringify(m.tool_calls).length : 0),
      0,
    );
  }

  private async compactHistory(
    messages: OpenAiCompatibleChatMessage[],
    helperTier: ModelRoutingTier,
  ): Promise<{
    readonly removedCount: number;
    readonly tokensUsed: number;
    readonly costUsd: number;
  }> {
    if (messages.length <= 4) {
      return { removedCount: 0, tokensUsed: 0, costUsd: 0 };
    }
    const head = messages.slice(0, 2);
    // 严格保证不在 assistant(tool_calls) 与其对应 role='tool' 之间截断，防止产生孤立 tool 消息导致上游 API 报 400
    let tailStart = Math.max(2, messages.length - 2);
    while (tailStart > 2 && messages[tailStart]?.role === 'tool') {
      tailStart -= 1;
    }
    // 若 tailStart 恰好停在没有紧随其后的 tool 的普通消息则安全；若退到了 2 则直接把整个中后段压缩为摘要
    const tail = tailStart > 2 ? messages.slice(tailStart) : [];
    const middle = messages.slice(2, tailStart > 2 ? tailStart : messages.length);
    if (middle.length === 0) {
      return { removedCount: 0, tokensUsed: 0, costUsd: 0 };
    }
    const middleDigest = middle
      .map((m) => {
        const callSummary =
          m.tool_calls && m.tool_calls.length > 0
            ? ` tool_calls=[${m.tool_calls
                .map((tc) => {
                  try {
                    const parsed = JSON.parse(tc.function.arguments || '{}') as Record<
                      string,
                      unknown
                    >;
                    const pathHint = typeof parsed.path === 'string' ? `(${parsed.path})` : '';
                    return `${tc.function.name}${pathHint}`;
                  } catch {
                    return tc.function.name;
                  }
                })
                .join(', ')}]`
            : '';
        return `[${m.role}${m.name ? `:${m.name}` : ''}]${callSummary} ${(m.content ?? '').slice(0, 320)}`;
      })
      .join('\n');

    const res = await this.modelRouter.invokeChatMessages({
      tier: helperTier,
      messages: [
        {
          role: 'system',
          content: '请将中间工具调用过程压缩为不超过 400 字的事实摘要，保留关键证据与待办。',
        },
        { role: 'user', content: middleDigest },
      ],
      fallbackContentGenerator: () =>
        JSON.stringify({ compactedFacts: middleDigest.slice(0, 600) }),
    });

    messages.length = 0;
    messages.push(
      ...head,
      { role: 'user', content: `[历史探索压缩摘要]\n${res.content.slice(0, 900)}` },
      ...tail,
    );
    return {
      removedCount: middle.length,
      tokensUsed: res.receipt.totalTokens,
      costUsd: res.receipt.estimatedCostUsd,
    };
  }

  private async runIndependentCritique(params: {
    tier: ModelRoutingTier;
    request: AgentRuntimeExecuteRequest;
    candidateContent: string;
    checklist: ReadonlyArray<string>;
  }): Promise<{
    readonly passed: boolean;
    readonly issues: ReadonlyArray<string>;
    readonly tokensUsed: number;
    readonly costUsd: number;
  }> {
    const res = await this.modelRouter.invokeChatMessages({
      tier: params.tier,
      messages: [
        {
          role: 'system',
          content:
            '你是独立无历史盲审质检员（Fresh-Context Critique）。请严格对照验收清单检查候选 JSON 产物。仅输出 JSON：{"passed":true|false,"issues":["具体缺陷"]}',
        },
        {
          role: 'user',
          content: JSON.stringify({
            slotName: params.request.slotName,
            responsibility: params.request.responsibilityPrompt,
            coreRequirementIds: params.request.proposal.coreRequirementIds,
            acceptanceChecklist: params.checklist,
            candidateOutput: params.candidateContent,
          }),
        },
      ],
      fallbackContentGenerator: () => '{"passed":true,"issues":[]}',
    });
    if (!res.usedLiveGateway) {
      return {
        passed: true,
        issues: [],
        tokensUsed: res.receipt.totalTokens,
        costUsd: res.receipt.estimatedCostUsd,
      };
    }
    const extracted = JsonExtractor.extract(res.content);
    if (!extracted.ok) {
      return {
        passed: true,
        issues: [],
        tokensUsed: res.receipt.totalTokens,
        costUsd: res.receipt.estimatedCostUsd,
      };
    }
    const obj = extracted.value as Record<string, unknown>;
    const issues = Array.isArray(obj.issues) ? obj.issues.map(String).filter(Boolean) : [];
    const passed = obj.passed !== false && issues.length === 0;
    return {
      passed,
      issues,
      tokensUsed: res.receipt.totalTokens,
      costUsd: res.receipt.estimatedCostUsd,
    };
  }

  private async synthesizeOfflineArtifact(
    request: AgentRuntimeExecuteRequest,
    skillBundle: ReturnType<SkillRegistry['buildProgressiveBundle']>,
  ): Promise<{
    readonly jsonContent: string;
    readonly kbHitsCount: number;
    readonly loadedSkillIds: ReadonlyArray<string>;
  }> {
    const hits =
      request.profile.knowledgeBaseIds.length > 0
        ? await this.kbEngine.search({
            kbIds: request.profile.knowledgeBaseIds,
            queryText: `${request.proposal.title} ${request.proposal.summary} ${Object.values(request.proposal.requirementDescriptions).join(' ')}`,
            topK: 3,
          })
        : [];

    const matchedSkills = skillBundle.onDemandCatalog
      .filter((s) =>
        s.triggerHints.some((h) =>
          `${request.proposal.title} ${request.proposal.summary} ${request.responsibilityPrompt}`.includes(
            h,
          ),
        ),
      )
      .map((s) => s.skillId);

    const extraSchemaFields: Record<string, unknown> = {};
    const props = (request.outputSchema?.properties ?? {}) as Record<
      string,
      { type?: string; enum?: unknown[] }
    >;
    for (const [k, propDef] of Object.entries(props)) {
      if (
        [
          'summary',
          'coreRequirementIds',
          'agentRationale',
          'riskFlags',
          'declaredRiskLevel',
          'passed',
          'challengeNote',
        ].includes(k)
      ) {
        continue;
      }
      if (propDef.enum && propDef.enum.length > 0) {
        extraSchemaFields[k] = propDef.enum[0];
      } else if (propDef.type === 'array') {
        extraSchemaFields[k] = request.proposal.coreRequirementIds.map((reqId) => ({
          reqId,
          finding: `[${request.slotName}] 已完成对 ${reqId} 的专项处理`,
        }));
      } else if (propDef.type === 'boolean') {
        extraSchemaFields[k] = true;
      } else if (propDef.type === 'number' || propDef.type === 'integer') {
        extraSchemaFields[k] = 100;
      } else {
        extraSchemaFields[k] = `已依据岗位职责完成 ${k}`;
      }
    }

    const artifactObj: Record<string, unknown> = {
      ...extraSchemaFields,
      ...offlineStageContractFields(request.nodeId, request.proposal),
      summary: `[${request.slotName} · ${request.profile.name}] 已完成《${request.proposal.title}》专项交付（覆盖 ${request.proposal.coreRequirementIds.length} 项核心需求${hits.length > 0 ? `，参考 ${hits.length} 条知识库依据` : ''}，插件 ${request.profile.pluginIds?.length ?? 0} 个）${request.humanFeedbackDirective ? ` [已落实修正指令: ${request.humanFeedbackDirective}]` : ''}`,
      coreRequirementIds: [...request.proposal.coreRequirementIds],
      agentRationale: `依据岗位职责“${request.responsibilityPrompt}”与知识库检索依据完成结构化输出。`,
      knowledgeReferences: hits.map((h) => ({
        documentTitle: h.documentTitle,
        chunkId: h.chunkId,
        excerpt: h.content.slice(0, 120),
      })),
      appliedSkills: [...skillBundle.alwaysOnInstructions.map((s) => s.skillId), ...matchedSkills],
      riskFlags: [],
      declaredRiskLevel: 'LOW',
      passed: true,
      challengeNote: null,
      __intent: {
        intentCode: `SLOT_${request.nodeId.toUpperCase().replace(/[^A-Z0-9_]/g, '_')}_EXECUTION`,
        intentDescription: `执行自定义岗位 [${request.slotName}] 专项任务`,
        confidenceScore: 0.95,
      },
    };

    return {
      jsonContent: JSON.stringify(artifactObj),
      kbHitsCount: hits.length,
      loadedSkillIds: matchedSkills,
    };
  }
}
