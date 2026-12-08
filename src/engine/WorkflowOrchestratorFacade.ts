/**
 * @file WorkflowOrchestratorFacade.ts
 * @description 外观模式 (Facade Pattern) 实现的多智能体研发协同管理总控门面。
 *
 * 将以下子系统组装为统一、内聚的面向对象服务接口：
 * 1. `DagWorkflowStateEngine` (DAG 状态机、不可变快照、分叉回退)
 * 2. 六大专业职能 Agent (`PM`, `PD`, `TechLead`, `Engineer`, `QA`, `DA`) + `SupervisorAgent`
 * 3. `BoundedNegotiationMediator` (受限轮次协商与超限熔断)
 * 4. `RiskEvaluationPipeline` (基于业务风险的动态门禁评估责任链)
 * 5. `PromptCacheManager` & `IntentFulfillmentTracker` & `RetrospectiveTaskRunner` (成本控制与复盘检测)
 * 6. `ImmutableAuditLedger` & `WorkflowEventBus` (全链路审计账本与实时前端通知推送)
 */

import {
  AbstractWorkerAgent,
  AgentExecutionInputContext,
  AgentExecutionOutcome,
  StageContractError,
  TokenBudgetExceededError,
} from '../agents/AbstractWorkerAgent.ts';
import { BoundedNegotiationMediator } from '../agents/BoundedNegotiationMediator.ts';
import { JsonExtractor } from '../agents/prompt/JsonExtractor.ts';
import { STAGE_PROMPT_SPECS } from '../agents/prompt/StagePromptSpecs.ts';
import { DataAnalystAgent } from '../agents/DataAnalystAgent.ts';
import { ProductDesignerAgent } from '../agents/ProductDesignerAgent.ts';
import { ProductManagerAgent } from '../agents/ProductManagerAgent.ts';
import { QualityAssuranceAgent } from '../agents/QualityAssuranceAgent.ts';
import { SoftwareEngineerAgent } from '../agents/SoftwareEngineerAgent.ts';
import { EscalateConflictToHumanCommand, SupervisorAgent } from '../agents/SupervisorAgent.ts';
import { TechLeadAgent } from '../agents/TechLeadAgent.ts';
import {
  DynamicJsonArtifactContract,
  PrdArtifactContract,
  ProjectProposalContract,
  QaVerificationArtifactContract,
  TechSpecArtifactContract,
  UiDesignArtifactContract,
} from '../domain/contracts.ts';
import {
  validateWorkflowBlueprint,
  type WorkflowBlueprint,
  type WorkflowEdge,
  type WorkflowSlotNode,
} from '../domain/workflowBlueprint.ts';
import { AgentConfigStore } from '../agents/config/AgentConfigStore.ts';
import { ConfigurableWorkerAgent } from '../agents/ConfigurableWorkerAgent.ts';
import { AgentKnowledgeBaseEngine } from '../agents/knowledge/AgentKnowledgeBaseEngine.ts';
import { AgentMcpManager } from '../agents/mcp/AgentMcpManager.ts';
import { LocalSandboxMcpServer } from '../agents/mcp/LocalSandboxMcpServer.ts';
import { AgentPluginRegistry } from '../agents/plugins/AgentPluginRegistry.ts';
import { AcpRuntimeAdapter } from '../agents/runtime/AcpRuntimeAdapter.ts';
import { BuiltinAgentRuntime } from '../agents/runtime/BuiltinAgentRuntime.ts';
import {
  ToolApprovalSuspendedError,
  type MidTurnExecutionCheckpoint,
} from '../agents/runtime/ExecutionCheckpointStore.ts';
import { SkillRegistry } from '../agents/skills/SkillRegistry.ts';
import { AgentPlaygroundService } from '../agents/training/AgentPlaygroundService.ts';
import { MetaArchitectService } from './MetaArchitectService.ts';
import { MarketplaceInstallService } from './MarketplaceInstallService.ts';
import { TeamConfigStore } from './TeamConfigStore.ts';
import { ProjectStore } from './ProjectStore.ts';
import { WorkflowBlueprintStore } from './WorkflowBlueprintStore.ts';
import {
  AgentRole,
  DecisionVerdict,
  GateActionType,
  ModelRoutingTier,
  NotificationCategory,
  SnapshotLifecycleState,
  WorkflowStageId,
} from '../domain/enums.ts';
import type { Project } from '../domain/project.ts';
import type { ScenarioHints } from '../domain/scenario.ts';
import {
  DEFAULT_PROJECT_TEAMS,
  resolveTeamMeta,
  type StageAccessEvaluation,
} from '../domain/rbac.ts';
import {
  AgentUserNotification,
  HumanDecisionRecord,
  type NegotiationTurnRecord,
  StageSnapshotMemento,
  StageTeamCommentRecord,
  type TeamCommentCategory,
} from '../domain/models.ts';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { WorkflowDomainEvent, WorkflowEventBus } from '../patterns/EventBus.ts';
import { FalseConsensusGuard } from '../patterns/FalseConsensusGuard.ts';
import { ModelEndpointDescriptor, ModelRouterGateway } from '../patterns/ModelRouterGateway.ts';
import { RiskEvaluationContext, RiskEvaluationPipeline } from '../patterns/RiskEvaluationChain.ts';
import { GitWorktreeSandboxManager } from '../sandbox/GitWorktreeSandboxManager.ts';
import { GatewayEmbeddingProvider } from '../telemetry/EmbeddingProvider.ts';
import { AgentRegistry } from '../agents/AgentRegistry.ts';
import { IntentFulfillmentTracker } from '../telemetry/IntentFulfillmentTracker.ts';
import { PromptCacheManager } from '../telemetry/PromptCacheManager.ts';
import {
  RetrospectiveEvaluationReport,
  RetrospectiveTaskRunner,
} from '../telemetry/RetrospectiveTaskRunner.ts';
import { DagWorkflowStateEngine, WorkflowRunState } from './DagWorkflowStateEngine.ts';
import { AuditTrailEntry, ImmutableAuditLedger } from './ImmutableAuditLedger.ts';
import {
  type PersistedGovernanceConfig,
  PersistenceRepository,
  type PersistenceDriver,
} from './PersistenceRepository.ts';
import { RbacGovernanceService } from './RbacGovernanceService.ts';
import { WorkflowDslConfiguration, WorkflowDslLoader } from './WorkflowDslLoader.ts';
import { StateReconstructor } from './pg/StateReconstructor.ts';
import type { TrimmedContext } from '../agents/context/ContextBudgetTrimmer.ts';
import { DependencyVersionsProvider } from '../agents/context/DependencyVersionsProvider.ts';
import { ToolRegistry } from '../agents/context/ToolRegistry.ts';
import { GitContextProvider } from '../agents/context/GitContextProvider.ts';
import { McpContextProvider } from '../agents/context/McpContextProvider.ts';
import { FigmaStubProvider } from '../agents/context/StubProviders.ts';
import { createAnalyticsProvider } from '../agents/context/WarehouseQueryProvider.ts';
import { ALL_CONTEXT_NEED_TYPES, STAGE_CONTEXT_NEEDS } from '../agents/context/types.ts';
import type { ContextNeed } from '../agents/context/types.ts';

import { MAX_AUTO_REPAIRS } from './repairLoop.ts';
import { PmCoordinationLedger, type PmChatMessageRecord } from './PmCoordinationLedger.ts';

function appendImpersonationAttribution(actorLabel: string, impersonatedByLabel?: string): string {
  const cleanAdmin = impersonatedByLabel?.trim();
  if (!cleanAdmin) {
    return actorLabel;
  }
  const tag = `(via ${cleanAdmin})`;
  if (actorLabel.includes(tag)) {
    return actorLabel;
  }
  return `${actorLabel} ${tag}`;
}

export class WorkflowOrchestratorFacade {
  public readonly eventBus: WorkflowEventBus;
  public readonly persistenceRepo: PersistenceRepository;
  public readonly sandboxManager: GitWorktreeSandboxManager;
  public readonly rbacService: RbacGovernanceService;
  public readonly auditLedger: ImmutableAuditLedger;
  public readonly cacheManager: PromptCacheManager;
  public readonly fulfillmentTracker: IntentFulfillmentTracker;
  public readonly modelRouter: ModelRouterGateway;
  public readonly falseConsensusGuard: FalseConsensusGuard;
  public readonly riskPipeline: RiskEvaluationPipeline;
  public readonly negotiationMediator: BoundedNegotiationMediator;
  public readonly supervisorAgent: SupervisorAgent;
  public readonly stateEngine: DagWorkflowStateEngine;
  public readonly retrospectiveRunner: RetrospectiveTaskRunner;
  public readonly pmLedger: PmCoordinationLedger;
  /** Phase 2-4：独立 Agent 资产库、正向知识库、渐进式 Skill、独立 MCP、自定义工作流蓝图与双 Runtime */
  public readonly agentConfigStore: AgentConfigStore;
  public readonly kbEngine: AgentKnowledgeBaseEngine;
  public readonly skillRegistry: SkillRegistry;
  public readonly mcpManager: AgentMcpManager;
  public readonly pluginRegistry: AgentPluginRegistry;
  public readonly blueprintStore: WorkflowBlueprintStore;
  public readonly teamConfigStore: TeamConfigStore;
  public readonly projectStore: ProjectStore;
  public readonly marketplace: MarketplaceInstallService;
  public readonly builtinRuntime: BuiltinAgentRuntime;
  public readonly acpRuntime: AcpRuntimeAdapter;
  public readonly playgroundService: AgentPlaygroundService;
  public readonly metaArchitect: MetaArchitectService;
  private dslConfig: WorkflowDslConfiguration;
  private activeRunIdAfterRestore: string | null = null;
  private contextRegistry: ToolRegistry | null = null;
  private readonly agentRegistry: Map<WorkflowStageId, AbstractWorkerAgent>;
  private readonly teamComments: StageTeamCommentRecord[];
  private readonly runExecutionLocks = new Map<string, Promise<void>>();

  public constructor(params?: {
    maxNegotiationTurns?: number;
    highRiskThreshold?: number;
    dslConfigPath?: string;
    dslConfiguration?: WorkflowDslConfiguration;
    persistenceDir?: string;
    sandboxRootDir?: string;
    databaseUrl?: string;
    persistenceDriver?: PersistenceDriver | null;
  }) {
    this.dslConfig =
      params?.dslConfiguration ?? WorkflowDslLoader.loadFromFile(params?.dslConfigPath);

    this.persistenceRepo = new PersistenceRepository(params?.persistenceDir, {
      databaseUrl: params?.databaseUrl,
      driver: params?.persistenceDriver,
    });
    this.sandboxManager = new GitWorktreeSandboxManager(params?.sandboxRootDir);
    this.rbacService = new RbacGovernanceService();
    this.eventBus = new WorkflowEventBus();
    this.modelRouter = new ModelRouterGateway();
    // G2：RAG 负向经验在 provider 在位时后台升级为真实 embedding（离线保持哈希降级）
    this.auditLedger = new ImmutableAuditLedger(
      this.persistenceRepo,
      new GatewayEmbeddingProvider(this.modelRouter),
    );
    this.eventBus.registerObserver(this.auditLedger);

    // G1：L2 语义缓存经网关 `/v1/embeddings` 取向量；端点不可用时平滑降级为仅 L1
    this.cacheManager = new PromptCacheManager(
      this.dslConfig.guardrails.enableSemanticCache,
      new GatewayEmbeddingProvider(this.modelRouter),
    );
    this.fulfillmentTracker = new IntentFulfillmentTracker();
    const envBaseUrl = (process.env.LLM_BASE_URL ?? process.env.LITELLM_BASE_URL ?? '')
      .trim()
      .replace(/\/v1\/?$/, '')
      .replace(/\/$/, '');
    const envModel = (process.env.LLM_MODEL ?? '').trim();
    const envSupportsSchema =
      process.env.LLM_SUPPORTS_JSON_SCHEMA !== undefined
        ? process.env.LLM_SUPPORTS_JSON_SCHEMA !== 'false'
        : undefined;
    const envTemp =
      process.env.LLM_TEMPERATURE !== undefined &&
      Number.isFinite(Number(process.env.LLM_TEMPERATURE))
        ? Number(process.env.LLM_TEMPERATURE)
        : undefined;
    const envCaps = {
      ...(envSupportsSchema !== undefined ? { supportsJsonSchema: envSupportsSchema } : {}),
      ...(envTemp !== undefined ? { recommendedTemperature: envTemp } : {}),
    };
    for (const [tier, cfg] of this.dslConfig.modelRouting.entries()) {
      const isLocalDefault = cfg.provider.toLowerCase().includes('local');
      const overrideModel =
        (isLocalDefault
          ? (process.env.LOCAL_LLM_MODEL ?? envModel)
          : (process.env.HIGH_REASONING_MODEL ?? envModel)
        ).trim() || cfg.modelName;
      this.modelRouter.registerEndpoint(
        new ModelEndpointDescriptor({
          tier,
          providerName: envBaseUrl ? 'OpenAI-Compatible-Gateway' : cfg.provider,
          modelIdentifier: overrideModel,
          costPer1kTokensUsd: cfg.costPer1kTokensUsd,
          isLocalPrivateModel: envBaseUrl ? false : isLocalDefault,
          ...(envBaseUrl ? { baseUrl: envBaseUrl } : {}),
          ...(Object.keys(envCaps).length > 0 ? { capabilities: envCaps } : {}),
        }),
      );
    }

    this.falseConsensusGuard = new FalseConsensusGuard();
    this.pmLedger = new PmCoordinationLedger();
    this.riskPipeline = new RiskEvaluationPipeline(
      params?.highRiskThreshold ?? this.dslConfig.guardrails.highRiskScoreThreshold,
    );
    this.negotiationMediator = new BoundedNegotiationMediator(
      this.eventBus,
      params?.maxNegotiationTurns ?? this.dslConfig.guardrails.maxNegotiationTurns,
    );
    // B1 + Pillar 4：注入对抗式双上下文 + 无历史盲审裁判执行器（同时兼容旧单回合 JSON mock；离线降级剧本）
    this.negotiationMediator.setRoundRunner({
      runTurn: async (input) => {
        try {
          const historyText =
            input.previousTurns.length > 0
              ? `\n\n历史交锋记录：\n${input.previousTurns
                  .map(
                    (t) =>
                      `- 第 ${t.turnIndex} 轮 [${t.responderAction ?? 'PROPOSAL'}]: ${t.responseResolution}${
                        t.challengerCritique ? ` | 挑战方否决意见: ${t.challengerCritique}` : ''
                      }`,
                  )
                  .join('\n')}`
              : '';

          // Step A：响应方独立调用
          const responderLlm = await this.modelRouter.invokeChatCompletion({
            tier: 'HIGH_REASONING_HYBRID' as never,
            systemPrompt: `你是研发流水线受限协商中的响应方（${input.responder}）。
当前是第 ${input.turnIndex}/${input.maxTurns} 轮。挑战方：${input.challenger}，响应方：${input.responder}。
协商主题：${input.topic}。
强制纪律：必须保住核心业务需求与验收标准，严禁为了结束对话而私自删减功能或用占位词降级；若无法在不降级范围/不增工期的前提下解决分歧，必须选 ESCALATE_TRADEOFF 交由人类拍板。
仅输出 JSON：{"action":"ACCEPT_AND_PATCH|REBUT_WITH_EVIDENCE|ESCALATE_TRADEOFF","responseResolution":"回应内容","concretePatch":"具体修改方案","optionAProposal":"方案A","optionBProposal":"方案B"}`,
            userPrompt: `质询焦点：${input.challengeContext}${historyText}`,
            fallbackContentGenerator: () => '',
          });
          if (!responderLlm.usedLiveGateway) {
            return null;
          }
          const responderParsed = JsonExtractor.extract(responderLlm.content);
          if (!responderParsed.ok) {
            return null;
          }
          const parsed = responderParsed.value as Record<string, unknown>;
          let totalTokens = responderLlm.receipt.totalTokens;

          const rawAction = parsed.action;
          const isAdversarialProtocol =
            rawAction === 'ACCEPT_AND_PATCH' ||
            rawAction === 'REBUT_WITH_EVIDENCE' ||
            rawAction === 'ESCALATE_TRADEOFF';

          // 向后兼容旧版单调用 mock（返回 consensusReached 且不带 action）
          if (!isAdversarialProtocol) {
            if (
              typeof parsed.responseResolution !== 'string' ||
              parsed.responseResolution.trim().length === 0 ||
              typeof parsed.consensusReached !== 'boolean'
            ) {
              return null;
            }
            return {
              responseResolution: parsed.responseResolution.trim(),
              consensusReached: parsed.consensusReached,
              optionAProposal: String(parsed.optionAProposal ?? ''),
              optionBProposal: String(parsed.optionBProposal ?? ''),
              tokensConsumed: totalTokens,
            };
          }

          if (
            typeof parsed.responseResolution !== 'string' ||
            parsed.responseResolution.trim().length === 0
          ) {
            return null;
          }
          const responseResolution = parsed.responseResolution.trim();
          const concretePatch = String(parsed.concretePatch ?? '').trim();
          const optionAProposal = String(parsed.optionAProposal ?? '');
          const optionBProposal = String(parsed.optionBProposal ?? '');

          // 触及权衡即刻上报人类，不空转剩余轮次
          if (rawAction === 'ESCALATE_TRADEOFF') {
            return {
              responseResolution,
              consensusReached: false,
              responderAction: 'ESCALATE_TRADEOFF',
              concretePatch,
              optionAProposal,
              optionBProposal,
              tokensConsumed: totalTokens,
            };
          }

          // Step B：挑战方独立复核调用（不与响应方共享同一调用与角色）
          const challengerLlm = await this.modelRouter.invokeChatCompletion({
            tier: 'HIGH_REASONING_HYBRID' as never,
            systemPrompt: `你是研发流水线对峙协商的挑战方独立复核者（${input.challenger}）。
你的职责是质量与工程边界守门人：
1. 若响应方未给出可落地的具体修补（concretePatch）或充分反驳证据，触发熔断交给人类拍板是完全正确的决定，严禁为了追求和谐而妥协；
2. 若发现回应中暗含需求缩水/验收降级，必须拒绝并标记 containsImplicitScopeCut=true。
仅输出 JSON：{"accepted":true/false,"critique":"复核结论","containsImplicitScopeCut":true/false}`,
            userPrompt: `原始质询：${input.challengeContext}\n响应方动作：${rawAction}\n响应内容：${responseResolution}\n具体修补方案：${concretePatch || '无'}${historyText}`,
            fallbackContentGenerator: () => '',
          });
          totalTokens += challengerLlm.receipt.totalTokens;
          const challengerParsed = challengerLlm.usedLiveGateway
            ? JsonExtractor.extract(challengerLlm.content)
            : { ok: false, value: null };
          if (!challengerParsed.ok) {
            return {
              responseResolution,
              consensusReached: false,
              responderAction: rawAction,
              concretePatch,
              challengerVerified: false,
              challengerCritique: '挑战方独立复核输出格式无效，禁止草率达成共识',
              optionAProposal,
              optionBProposal,
              tokensConsumed: totalTokens,
            };
          }
          const cObj = challengerParsed.value as Record<string, unknown>;
          const challengerAccepted =
            cObj.accepted === true && cObj.containsImplicitScopeCut !== true;
          const challengerCritique = String(cObj.critique ?? '').trim();
          if (!challengerAccepted) {
            return {
              responseResolution,
              consensusReached: false,
              responderAction: rawAction,
              concretePatch,
              challengerVerified: false,
              challengerCritique:
                challengerCritique || '挑战方独立复核认定当前修补仍无法消除工程风险或隐含范围缩水',
              optionAProposal,
              optionBProposal,
              tokensConsumed: totalTokens,
            };
          }

          // Step C：无历史盲审裁判（Fresh-Context Blind Judge：不传聊天历史，仅查 Diff/修补是否存在迎合式软降级）
          const judgeLlm = await this.modelRouter.invokeChatCompletion({
            tier: 'HIGH_REASONING_HYBRID' as never,
            systemPrompt: `你是研发流水线的防伪共识独立盲审裁判（Anti-Sycophancy Blind Judge）。
你看不到双方协商对话客套过程，仅审视原始问题与最终承诺的修补方案：
一旦发现任何隐性功能阉割、指标/验收标准放宽或占位延迟兑现，必须判定 hasImplicitDowngrade=true。
仅输出 JSON：{"hasImplicitDowngrade":true/false,"reason":"盲审结论"}`,
            userPrompt: `原始分歧：${input.challengeContext}\n响应方承诺：${responseResolution}\n具体修补：${concretePatch || '无'}`,
            fallbackContentGenerator: () => '',
          });
          totalTokens += judgeLlm.receipt.totalTokens;
          const judgeParsed = judgeLlm.usedLiveGateway
            ? JsonExtractor.extract(judgeLlm.content)
            : { ok: false, value: null };
          if (!judgeParsed.ok) {
            return {
              responseResolution,
              consensusReached: false,
              responderAction: rawAction,
              concretePatch,
              challengerVerified: true,
              challengerCritique,
              independentJudgePassed: false,
              independentJudgeReason: '盲审裁判未返回有效 JSON 判定，保守拦截共识',
              optionAProposal,
              optionBProposal,
              tokensConsumed: totalTokens,
            };
          }
          const jObj = judgeParsed.value as Record<string, unknown>;
          const judgePassed = jObj.hasImplicitDowngrade !== true;
          const judgeReason = String(jObj.reason ?? '').trim();

          return {
            responseResolution,
            consensusReached: judgePassed,
            responderAction: rawAction,
            concretePatch,
            challengerVerified: true,
            challengerCritique,
            independentJudgePassed: judgePassed,
            independentJudgeReason: judgeReason || undefined,
            optionAProposal,
            optionBProposal,
            tokensConsumed: totalTokens,
          };
        } catch {
          return null;
        }
      },
    });
    this.supervisorAgent = new SupervisorAgent(this.eventBus, this.modelRouter);
    this.stateEngine = new DagWorkflowStateEngine();
    this.retrospectiveRunner = new RetrospectiveTaskRunner({
      cacheManager: this.cacheManager,
      fulfillmentTracker: this.fulfillmentTracker,
    });

    const sharedAgentDeps = {
      eventBus: this.eventBus,
      cacheManager: this.cacheManager,
      fulfillmentTracker: this.fulfillmentTracker,
      modelRouter: this.modelRouter,
      falseConsensusGuard: this.falseConsensusGuard,
      sandboxManager: this.sandboxManager,
      maxExecutionRetries: this.dslConfig.guardrails.maxExecutionRetries,
    };

    this.agentRegistry = new Map<WorkflowStageId, AbstractWorkerAgent>([
      [WorkflowStageId.STAGE_1_PM, new ProductManagerAgent(sharedAgentDeps)],
      [WorkflowStageId.STAGE_2_PD, new ProductDesignerAgent(sharedAgentDeps)],
      [WorkflowStageId.STAGE_3A_TECH_SPEC, new TechLeadAgent(sharedAgentDeps)],
      [WorkflowStageId.STAGE_3B_ENGINEER, new SoftwareEngineerAgent(sharedAgentDeps)],
      [WorkflowStageId.STAGE_4_QA, new QualityAssuranceAgent(sharedAgentDeps)],
      [WorkflowStageId.STAGE_5_DA, new DataAnalystAgent(sharedAgentDeps)],
    ]);
    this.teamComments = [];

    // C1：创建 ToolRegistry 并注册 ContextProvider（E1 用 GIT_REPO_PATH 时启用；P1-3 接入依赖版本 Provider）
    this.contextRegistry = new ToolRegistry(4000);
    const gitRepoPath = process.env.GIT_REPO_PATH ?? '';
    if (gitRepoPath && fs.existsSync(gitRepoPath)) {
      this.contextRegistry.register(new GitContextProvider(gitRepoPath));
    }
    this.contextRegistry.register(
      new DependencyVersionsProvider(
        gitRepoPath && fs.existsSync(gitRepoPath) ? gitRepoPath : process.cwd(),
      ),
    );
    // 步骤 3：Figma(2)/数仓(5)——配置了 MCP URL 时走真实 MCP server，否则确定性 stub 补位（D-2）
    const figmaMcpUrl = process.env.FIGMA_MCP_URL ?? '';
    if (figmaMcpUrl) {
      this.contextRegistry.register(
        new McpContextProvider({
          name: 'figma-mcp',
          serverUrl: figmaMcpUrl,
          resolvableTypes: ['figma_components'],
          toolName: 'get_figma_components',
        }),
      );
    } else {
      this.contextRegistry.register(new FigmaStubProvider());
    }
    // G11：analytics_metrics 的 Provider 由工厂按 env 选择（MCP > 只读数仓直连 > stub）
    this.contextRegistry.register(createAnalyticsProvider());
    // 注入到所有 Agent
    for (const agent of this.agentRegistry.values()) {
      agent.setContextRegistry(this.contextRegistry);
    }

    // Phase 2-4：初始化独立 Agent 资产层、知识库、渐进式 Skill、独立 MCP、工作流蓝图仓库与双 Runtime
    this.agentConfigStore = new AgentConfigStore({ seedBuiltins: true });
    this.agentConfigStore.seedGeneralPurposePresets();
    this.kbEngine = new AgentKnowledgeBaseEngine({
      embeddingProvider: new GatewayEmbeddingProvider(this.modelRouter),
    });
    this.skillRegistry = new SkillRegistry({ seedBuiltins: true });
    this.mcpManager = new AgentMcpManager();
    this.mcpManager.registerInProcessServer(
      'mcp_local_sandbox',
      new LocalSandboxMcpServer({
        rootDir: this.sandboxManager.getRootDir(),
        allowWrite: true,
        allowTestExec: true,
      }),
    );
    this.pluginRegistry = new AgentPluginRegistry({ seedBuiltins: true });
    this.blueprintStore = new WorkflowBlueprintStore({
      initialDsl: this.dslConfig,
      agentStore: this.agentConfigStore,
    });
    this.blueprintStore.seedGeneralPurposeBlueprints(this.agentConfigStore);
    this.teamConfigStore = new TeamConfigStore();
    this.projectStore = new ProjectStore(
      path.join(this.persistenceRepo.getStorageDir(), 'projects.json'),
    );
    this.marketplace = new MarketplaceInstallService({
      agentConfigStore: this.agentConfigStore,
      blueprintStore: this.blueprintStore,
      teamConfigStore: this.teamConfigStore,
      pluginRegistry: this.pluginRegistry,
    });
    this.builtinRuntime = new BuiltinAgentRuntime({
      modelRouter: this.modelRouter,
      kbEngine: this.kbEngine,
      skillRegistry: this.skillRegistry,
      mcpManager: this.mcpManager,
      agentConfigStore: this.agentConfigStore,
      pluginRegistry: this.pluginRegistry,
    });
    this.acpRuntime = new AcpRuntimeAdapter({
      modelRouter: this.modelRouter,
    });
    this.playgroundService = new AgentPlaygroundService({
      agentConfigStore: this.agentConfigStore,
      skillRegistry: this.skillRegistry,
      negativeRag: this.auditLedger.ragEngine,
      modelRouter: this.modelRouter,
      builtinRuntime: this.builtinRuntime,
      acpRuntime: this.acpRuntime,
    });
    this.metaArchitect = new MetaArchitectService({
      modelRouter: this.modelRouter,
      agentConfigStore: this.agentConfigStore,
      skillRegistry: this.skillRegistry,
      kbEngine: this.kbEngine,
    });
  }

  public addTeamComment(params: {
    runId: string;
    stageId: WorkflowStageId;
    actorUserId: string;
    content: string;
    category?: TeamCommentCategory;
    persist?: boolean;
    impersonatedByLabel?: string;
  }): StageTeamCommentRecord {
    const user = this.rbacService.getUserOrDefault(params.actorUserId);
    const attributedAuthorName = appendImpersonationAttribution(
      user.displayName,
      params.impersonatedByLabel,
    );
    const comment = new StageTeamCommentRecord({
      commentId: `CMT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      runId: params.runId,
      stageId: params.stageId,
      authorUserId: user.userId,
      authorName: attributedAuthorName,
      authorJobTitle: user.jobTitle,
      authorBadge: user.avatarBadge,
      content: params.content,
      category: params.category ?? 'COMMENT',
    });
    this.teamComments.push(comment);
    if (params.persist !== false && this.stateEngine.getAllRuns().length > 0) {
      this.syncPersistenceState();
    }
    return comment;
  }

  /** 记录项目内的用户操作（认领、配置修改、门禁留言），与 Agent 事件区分。 */
  public recordProjectUserOperation(params: {
    runId: string;
    stageId: string;
    actorUserId: string;
    actionType: string;
    summary: string;
    metadata?: Record<string, unknown>;
  }): void {
    const user = this.rbacService.getUserStrict(params.actorUserId);
    this.auditLedger.recordUserOperation(
      new AuditTrailEntry({
        entryId: `AUDIT-USER-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        runId: params.runId,
        branchId: this.stateEngine.getRunOrThrow(params.runId).getActiveBranchId(),
        stageId: params.stageId as WorkflowStageId,
        actor: user.displayName,
        actorType: user.isAdmin() ? 'ADMIN' : 'USER',
        actorUserId: user.userId,
        actionType: params.actionType,
        summary: params.summary,
        metadata: params.metadata,
      }),
    );
    this.syncPersistenceState();
  }

  /** AUDIT-9：恢复持久化的团队评论（幂等去重，不重新触发持久化） */
  public restoreTeamComment(comment: StageTeamCommentRecord): void {
    const exists = this.teamComments.some((c) => c.commentId === comment.commentId);
    if (!exists) {
      this.teamComments.push(comment);
    }
  }

  public getAllTeamComments(): ReadonlyArray<StageTeamCommentRecord> {
    return [...this.teamComments];
  }

  public getTeamComments(
    runId: string,
    stageId?: WorkflowStageId,
  ): ReadonlyArray<StageTeamCommentRecord> {
    return this.teamComments.filter(
      (c) => c.runId === runId && (stageId === undefined || c.stageId === stageId),
    );
  }

  private seedInitialTeamCommentsForRun(runState: WorkflowRunState): void {
    const runId = runState.runId;
    const reqList = runState.proposal.coreRequirementIds.join(', ');
    this.addTeamComment({
      runId,
      stageId: WorkflowStageId.STAGE_1_PM,
      actorUserId: 'user-pm-01',
      content: `已完成《${runState.proposal.title}》核心需求（${reqList}）与埋点事件对齐，请各位同事在各环节评审时重点关注权限边界与响应耗时。`,
      category: 'COMMENT',
      persist: false,
    });
    this.addTeamComment({
      runId,
      stageId: WorkflowStageId.STAGE_1_PM,
      actorUserId: 'user-tech-01',
      content:
        '收到，架构组已审阅 Stage 1 的非功能性约束，后续在 Stage 3a 会同步设计多租户 RBAC 索引与幂等防重机制。',
      category: 'COMMENT',
      persist: false,
    });
    this.addTeamComment({
      runId,
      stageId: WorkflowStageId.STAGE_2_PD,
      actorUserId: 'user-pd-01',
      content:
        'PD Agent 评估三维实时画布在移动端存在首屏性能瓶颈，我倾向于采纳方案 A（企业标准双栏折叠抽屉组件），既符合现有设计系统又不会拖慢排期。',
      category: 'COMMENT',
      persist: false,
    });
    this.addTeamComment({
      runId,
      stageId: WorkflowStageId.STAGE_3A_TECH_SPEC,
      actorUserId: 'user-eng-01',
      content:
        '研发侧已预检接口契约，一旦架构师签核完 Stage 3a 的表结构变更，Engineer Agent 即可在独立 Worktree 分支落盘领域服务代码。',
      category: 'COMMENT',
      persist: false,
    });
  }

  public getWorkflowDslConfig(): WorkflowDslConfiguration {
    return this.dslConfig;
  }

  public reloadWorkflowDsl(dslOrPath: WorkflowDslConfiguration | string): WorkflowDslConfiguration {
    this.dslConfig =
      typeof dslOrPath === 'string' ? WorkflowDslLoader.loadFromFile(dslOrPath) : dslOrPath;
    return this.dslConfig;
  }

  /**
   * 发起新研发提案并自动推进流水线，直到遇到高风险/冲突人工门禁或全部完成。
   * A1：Agent 内部为真实 LLM 调用（异步）；演示开关经 scenarioHints 注入（J1）。
   */
  public async startProposalWorkflow(params: {
    proposal: ProjectProposalContract;
    initiatorActor: string;
    initiatorUserId?: string;
    teamId?: string;
    teamName?: string;
    scenarioHints?: ScenarioHints;
  }): Promise<WorkflowRunState> {
    const validation = params.proposal.validateContractIntegrity();
    if (!validation.isValid()) {
      throw new Error(`提案契约校验不通过：${validation.getViolations().join('; ')}`);
    }

    const initiatorUser = params.initiatorUserId
      ? this.rbacService.getUserOrDefault(params.initiatorUserId)
      : null;
    const team = resolveTeamMeta(
      params.teamId ?? initiatorUser?.teamId,
      params.teamName ?? initiatorUser?.teamName,
    );

    const runId = `RUN-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const runState = this.stateEngine.createRun({
      runId,
      proposal: params.proposal,
      initiatorActor: params.initiatorActor,
      createdByUserId: params.initiatorUserId,
      teamId: team.teamId,
      teamName: team.teamName,
      stagePipeline: this.dslConfig.getStageOrder(),
      workflowTemplateId: this.dslConfig.id,
      scenarioHints: params.scenarioHints,
      tokenBudget: this.dslConfig.guardrails.tokenBudgetLimit,
    });

    this.seedInitialTeamCommentsForRun(runState);

    await this.withRunLock(runId, async () => {
      await this.continueExecutionUntilGateOrCompleteUnlocked(runId);
    });
    return runState;
  }

  /**
   * 把标准流水线蓝图克隆成只属于本次项目的运行蓝图。
   * 每个岗位的 boundAgentId 换成该项目的 ProjectAgent，从而让知识库、插件和技能进入 DAG。
   * 不写回蓝图仓库，避免项目副本污染可复用模板。
   */
  public buildProjectRuntimeBlueprint(project: Project): WorkflowBlueprint {
    const template = this.blueprintStore.getBlueprint(this.dslConfig.id);
    if (!template) {
      throw new Error(`未找到标准工作流蓝图: ${this.dslConfig.id}`);
    }
    const frozen = JSON.parse(JSON.stringify(template)) as WorkflowBlueprint;
    const agentsBySlot = new Map(project.agents.map((agent) => [agent.slotId, agent]));
    const missing: string[] = [];
    const nodes = frozen.nodes.map((node) => {
      const bound = agentsBySlot.get(node.nodeId);
      if (!bound) {
        missing.push(node.nodeId);
        return node;
      }
      if (!this.agentConfigStore.getProfile(bound.projectAgentId)) {
        throw new Error(`项目 Agent 配置不存在: ${bound.projectAgentId}`);
      }
      return {
        ...node,
        slotName: bound.slotName,
        boundAgentId: bound.projectAgentId,
      };
    });
    if (missing.length > 0) {
      throw new Error(`项目 Agent 团队未覆盖工作流岗位: ${missing.join(', ')}`);
    }
    return {
      ...frozen,
      blueprintId: `${template.blueprintId}__${project.projectId}`,
      name: `${project.name} 运行蓝图`,
      description: `项目 ${project.projectId} 的运行期蓝图，岗位绑定到项目内 Agent`,
      isBuiltinTemplate: false,
      status: 'READY',
      nodes,
    };
  }

  public async startProjectWorkflow(params: {
    project: Project;
    proposal: ProjectProposalContract;
    initiatorActor: string;
    initiatorUserId?: string;
    scenarioHints?: ScenarioHints;
  }): Promise<WorkflowRunState> {
    return await this.startBlueprintWorkflow({
      blueprint: this.buildProjectRuntimeBlueprint(params.project),
      proposal: params.proposal,
      initiatorActor: params.initiatorActor,
      initiatorUserId: params.initiatorUserId,
      teamId: params.project.teamId,
      teamName: params.project.teamName,
      scenarioHints: params.scenarioHints,
    });
  }

  /**
   * Phase 4：按自定义工作流蓝图（WorkflowBlueprint）与槽位绑定（WorkflowBinding）启动真 DAG 运行。
   * 可传入已冻结的 blueprint，避免把项目运行蓝图写回可复用模板仓库。
   * 启动前强制校验蓝图无环且无未填充的空位槽位（boundAgentId === null 将明确阻断并提示）。
   */
  public async startBlueprintWorkflow(params: {
    blueprintId?: string;
    blueprint?: WorkflowBlueprint;
    proposal: ProjectProposalContract;
    initiatorActor: string;
    initiatorUserId?: string;
    teamId?: string;
    teamName?: string;
    scenarioHints?: ScenarioHints;
  }): Promise<WorkflowRunState> {
    const validation = params.proposal.validateContractIntegrity();
    if (!validation.isValid()) {
      throw new Error(`提案契约校验不通过：${validation.getViolations().join('; ')}`);
    }
    const blueprint =
      params.blueprint ??
      (params.blueprintId ? this.blueprintStore.getBlueprint(params.blueprintId) : undefined);
    if (!blueprint) {
      throw new Error(`未找到工作流蓝图: [${params.blueprintId ?? 'inline'}]`);
    }
    const knownAgentIds = new Set(this.agentConfigStore.listProfiles().map((p) => p.agentId));
    const bpCheck = validateWorkflowBlueprint(blueprint, {
      requireFullyBound: true,
      knownAgentIds,
    });
    if (!bpCheck.valid || !bpCheck.runnable) {
      throw new Error(`工作流蓝图 [${blueprint.name}] 不可启动：${bpCheck.errors.join('；')}`);
    }

    // 固化运行时的蓝图快照（防止后续编辑模板污染历史运行）
    const frozenBlueprint: WorkflowBlueprint = JSON.parse(
      JSON.stringify(blueprint),
    ) as WorkflowBlueprint;
    const initiatorUser = params.initiatorUserId
      ? this.rbacService.getUserOrDefault(params.initiatorUserId)
      : null;
    const team = resolveTeamMeta(
      params.teamId ?? initiatorUser?.teamId,
      params.teamName ?? initiatorUser?.teamName,
    );
    const runId = `RUN-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const runState = this.stateEngine.createRun({
      runId,
      proposal: params.proposal,
      initiatorActor: params.initiatorActor,
      createdByUserId: params.initiatorUserId,
      teamId: team.teamId,
      teamName: team.teamName,
      stagePipeline: bpCheck.topologicalOrder as WorkflowStageId[],
      workflowTemplateId: frozenBlueprint.blueprintId,
      blueprintSnapshot: frozenBlueprint,
      scenarioHints: params.scenarioHints,
      tokenBudget: frozenBlueprint.guardrails.tokenBudgetLimit,
    });

    await this.withRunLock(runId, async () => {
      await this.continueBlueprintExecutionUnlocked(runState);
    });
    return runState;
  }

  /**
   * Phase 4：安全评估蓝图边条件（无 eval，支持 artifact.passed / challengeNote / riskFlags / declaredRiskLevel）
   */
  private evaluateBlueprintEdgeCondition(
    edge: WorkflowEdge,
    artifact: DynamicJsonArtifactContract,
  ): boolean {
    const expr = (edge.conditionExpr ?? '').trim();
    if (!expr) {
      if (edge.kind === 'LOOP_BACK') {
        return artifact.passed === false;
      }
      if (edge.kind === 'NEGOTIATE') {
        return artifact.challengeNote !== null && artifact.challengeNote.length > 0;
      }
      return true;
    }
    if (/artifact\.passed\s*===?\s*false/i.test(expr)) {
      return artifact.passed === false;
    }
    if (/artifact\.passed\s*===?\s*true/i.test(expr)) {
      return artifact.passed === true;
    }
    if (/artifact\.challengeNote\s*!==?\s*null/i.test(expr)) {
      return artifact.challengeNote !== null && artifact.challengeNote.length > 0;
    }
    if (/artifact\.riskFlags\.length\s*>\s*0/i.test(expr)) {
      return artifact.riskFlags.length > 0;
    }
    const riskMatch = expr.match(
      /artifact\.declaredRiskLevel\s*===?\s*['"]?(HIGH|CRITICAL|MEDIUM|LOW)['"]?/i,
    );
    if (riskMatch) {
      return artifact.declaredRiskLevel.toUpperCase() === riskMatch[1].toUpperCase();
    }
    return false;
  }

  /**
   * 自我编排 — 运行期动态重规划：在指定目标节点之前插入新岗位槽位并继续推进
   */
  public async replanInsertNode(params: {
    runId: string;
    beforeNodeId: string;
    newNode: WorkflowSlotNode;
    actorUserId?: string;
    reason?: string;
  }): Promise<WorkflowRunState> {
    return await this.withRunLock(params.runId, async () => {
      const runState = this.stateEngine.getRunOrThrow(params.runId);
      runState.replanInsertNodeBefore({
        beforeNodeId: params.beforeNodeId,
        newNode: params.newNode,
      });
      this.eventBus.publishNotification(
        new AgentUserNotification({
          notificationId: `NOTIF-REPLAN-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          runId: runState.runId,
          branchId: runState.getActiveBranchId(),
          stageId: params.newNode.nodeId as WorkflowStageId,
          senderRole: AgentRole.SUPERVISOR,
          category: NotificationCategory.STAGE_PROGRESS,
          title: `【运行期动态重规划】已在 [${params.beforeNodeId}] 前插入岗位 [${params.newNode.slotName}]`,
          message:
            params.reason ?? `动态插入槽位 ${params.newNode.nodeId}，将在前置依赖完成后自动执行`,
          relatedSnapshotId: 'REPLAN',
          requiresHumanAction: false,
        }),
      );
      this.syncPersistenceState();
      return runState;
    });
  }

  /**
   * Harness 原语 — 事中工具审批断点恢复：人类对挂起的高危工具调用做出允许/拒绝裁决，无损续跑该节点与后续 DAG
   */
  public async resolveToolCheckpointAndResume(params: {
    checkpointId: string;
    approved: boolean;
    actorUserId?: string;
    comment?: string;
  }): Promise<WorkflowRunState> {
    const cp = this.builtinRuntime.checkpointStore.getCheckpoint(params.checkpointId);
    if (!cp) {
      throw new Error(`未找到待审批的工具断点: [${params.checkpointId}]`);
    }
    return await this.withRunLock(cp.runId, async () => {
      const user = this.rbacService.getUserOrDefault(params.actorUserId ?? 'user-admin-01');
      const resolved = this.builtinRuntime.checkpointStore.resolveCheckpoint({
        checkpointId: params.checkpointId,
        approved: params.approved,
        resolvedBy: `${user.displayName} (${user.jobTitle})`,
        comment: params.comment,
      });
      this.eventBus.resolveNotificationBySnapshotId(`CHK:${resolved.checkpointId}`);
      const runState = this.stateEngine.getRunOrThrow(cp.runId);
      runState.setNodeStatus(cp.nodeId, 'PENDING');
      runState.setStatus('RUNNING');
      return await this.continueBlueprintExecutionUnlocked(runState, {
        checkpoint: resolved,
        decision: { approved: params.approved, comment: params.comment },
      });
    });
  }

  /**
   * 项目 DAG 的工程岗位不会走旧的专职 Engineer 类。
   * 在它执行前把可运行源码和单测写入沙箱，代码页才看得到文件。
   */
  private ensureEngineerWorkspace(runState: WorkflowRunState): void {
    const branchId = runState.getActiveBranchId();
    const existing = this.sandboxManager.getWorkspaceSummary(runState.runId, branchId);
    if (existing.generatedFiles.length > 0) {
      return;
    }
    this.sandboxManager.provisionWorktreeAndWriteCode({
      runId: runState.runId,
      branchId,
      proposalTitle: runState.proposal.title,
      requirementIds: runState.proposal.coreRequirementIds,
      requirementDescriptions: runState.proposal.requirementDescriptions,
    });
  }

  /**
   * Phase 4 + 自我编排：真 DAG 蓝图执行循环（支持同层并行节点、动态 Map-Reduce 扇出裂变、事中断点挂起续跑、通用 NEGOTIATE/LOOP_BACK）
   */
  private async continueBlueprintExecutionUnlocked(
    runState: WorkflowRunState,
    resumePayload?: {
      readonly checkpoint: MidTurnExecutionCheckpoint;
      readonly decision: { readonly approved: boolean; readonly comment?: string };
    },
  ): Promise<WorkflowRunState> {
    let activeResume = resumePayload;

    while (runState.getStatus() === 'RUNNING') {
      const blueprint = runState.getBlueprintSnapshot();
      if (!blueprint) {
        return await this.continueExecutionUntilGateOrCompleteUnlocked(runState.runId);
      }

      const nodeById = new Map<string, WorkflowSlotNode>(blueprint.nodes.map((n) => [n.nodeId, n]));
      const digestFieldsByNode = new Map<string, ReadonlyArray<string>>();
      for (const n of blueprint.nodes) {
        if (n.digestFields && n.digestFields.length > 0) {
          digestFieldsByNode.set(n.nodeId, n.digestFields);
        }
      }

      if (runState.areAllBlueprintNodesCompleted()) {
        runState.setStatus('COMPLETED');
        this.onRunReachedTerminalState(runState);
        break;
      }

      const readyNodeIds = runState.getReadyNodeIds();
      if (readyNodeIds.length === 0) {
        if (runState.hasAnyPendingGateNode()) {
          runState.setStatus('PAUSED_AT_HUMAN_GATE');
        }
        break;
      }

      const rollbackDirective = runState.consumePendingRollbackDirective();

      // 同层就绪节点并行执行（如 1 统筹 -> 2 并行审查 或动态 Map-Reduce 裂变出的 N 个子节点）
      const batchResults = await Promise.all(
        readyNodeIds.map(async (nodeId) => {
          const slot = nodeById.get(nodeId);
          if (!slot || !slot.boundAgentId) {
            throw new Error(`工作流槽位 [${nodeId}] 未绑定有效 Agent`);
          }
          const profile = this.agentConfigStore.getProfile(slot.boundAgentId);
          if (!profile) {
            throw new Error(`槽位 [${nodeId}] 绑定的 Agent [${slot.boundAgentId}] 不存在`);
          }

          runState.setNodeStatus(nodeId, 'RUNNING');
          if (slot.nodeId === 'STAGE_3B_ENGINEER') {
            this.ensureEngineerWorkspace(runState);
          }
          const runtime = profile.runtime.type === 'acp' ? this.acpRuntime : this.builtinRuntime;
          const hasOutgoingDelegateEdges = blueprint.edges.some(
            (e) => e.fromNodeId === slot.nodeId && e.kind === 'DELEGATE',
          );
          const runRelWorkingDir = path.relative(
            this.sandboxManager.getRootDir(),
            this.sandboxManager.resolveWorkspacePath(runState.runId, runState.getActiveBranchId()),
          );
          const worker = new ConfigurableWorkerAgent({
            profile,
            nodeId: slot.nodeId,
            slotName: slot.slotName,
            responsibilityPrompt: slot.responsibilityPrompt,
            outputSchema: slot.outputSchemaOverride ?? profile.defaultOutputSchema,
            digestFieldsByNode,
            workingDir: runRelWorkingDir,
            requiredVerificationTools: slot.requiredVerificationTools,
            runtime,
            eventBus: this.eventBus,
            cacheManager: this.cacheManager,
            fulfillmentTracker: this.fulfillmentTracker,
            modelRouter: this.modelRouter,
            falseConsensusGuard: this.falseConsensusGuard,
            maxExecutionRetries: blueprint.guardrails.maxExecutionRetries,
            maxDelegationDepth: hasOutgoingDelegateEdges ? 0 : 1,
          });

          const lessons = await this.auditLedger.getRejectionLessonsForStage(
            nodeId as WorkflowStageId,
            `${runState.proposal.title} ${runState.proposal.summary}`,
            5,
            profile.agentId,
          );

          const inputCtx = new AgentExecutionInputContext({
            runId: runState.runId,
            branchId: runState.getActiveBranchId(),
            proposal: runState.proposal,
            upstreamArtifacts: runState.getApprovedUpstreamArtifactsMap(),
            historicalRejectionLessons: lessons,
            humanFeedbackDirective: rollbackDirective,
            scenarioHints: runState.scenarioHints,
            tokenBudgetRemaining:
              runState.getTokenBudget() <= 0
                ? -1
                : Math.max(0, runState.getTokenBudget() - runState.getTokensUsedTotal()),
          });

          const isResumingThisNode = activeResume?.checkpoint.nodeId === nodeId;
          try {
            const outcome = await worker.executeStagePipeline(inputCtx, {
              skipCache: !blueprint.guardrails.enableSemanticCache || isResumingThisNode,
              ...(isResumingThisNode
                ? {
                    resumeCheckpoint: activeResume!.checkpoint,
                    resumeDecision: activeResume!.decision,
                  }
                : {}),
            });
            return { ok: true as const, slot, profile, worker, outcome };
          } catch (err) {
            return { ok: false as const, slot, profile, error: err };
          }
        }),
      );
      activeResume = undefined;

      let triggeredLoopBack = false;
      let anyPausedForHuman = false;

      for (const item of batchResults) {
        if (!item.ok) {
          if (item.error instanceof ToolApprovalSuspendedError) {
            const cp = item.error.checkpoint;
            runState.setNodeStatus(item.slot.nodeId, 'PENDING_HUMAN_GATE');
            anyPausedForHuman = true;
            this.eventBus.publishNotification(
              new AgentUserNotification({
                notificationId: `NOTIF-CHK-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                runId: runState.runId,
                branchId: runState.getActiveBranchId(),
                stageId: item.slot.nodeId as WorkflowStageId,
                senderRole: item.profile.agentId as AgentRole,
                category: NotificationCategory.PENDING_VERIFICATION,
                title: `【事中工具审批暂停】${item.slot.slotName} 请求调用 ${cp.pendingToolCall.name}`,
                message: `原因：${cp.reason}。参数：${JSON.stringify(cp.pendingToolCall.args).slice(0, 200)}`,
                relatedSnapshotId: `CHK:${cp.checkpointId}`,
                requiresHumanAction: true,
                actionOptions: [
                  {
                    actionKey: 'APPROVE_TOOL',
                    label: '批准执行该工具并续跑',
                    verdict: DecisionVerdict.APPROVE,
                  },
                  {
                    actionKey: 'DENY_TOOL',
                    label: '拒绝执行并令 Agent 改用安全方案',
                    verdict: DecisionVerdict.REJECT,
                  },
                ],
              }),
            );
            continue;
          }

          const isBudget = item.error instanceof TokenBudgetExceededError;
          runState.setStatus(isBudget ? 'ABORTED_TOKEN_BUDGET' : 'ABORTED');
          this.onRunReachedTerminalState(runState);
          const errMsg = item.error instanceof Error ? item.error.message : String(item.error);
          this.eventBus.publishNotification(
            new AgentUserNotification({
              notificationId: `NOTIF-BP-FAIL-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              runId: runState.runId,
              branchId: runState.getActiveBranchId(),
              stageId: item.slot.nodeId as WorkflowStageId,
              senderRole: item.profile.agentId as AgentRole,
              category: isBudget
                ? NotificationCategory.TOKEN_BUDGET_EXCEEDED
                : NotificationCategory.STAGE_CONTRACT_FAILED,
              title: isBudget
                ? `【Token 预算熔断】${item.slot.slotName} 剩余预算不足`
                : `【阶段契约失败】${item.slot.slotName} 自愈重试后仍未达标`,
              message: errMsg,
              relatedSnapshotId: `RETRY:${item.slot.nodeId}:${Date.now()}`,
              requiresHumanAction: true,
              actionOptions: [
                {
                  actionKey: 'RETRY_STAGE',
                  label: '已排查原因，重试本节点',
                  verdict: DecisionVerdict.APPROVE,
                },
              ],
            }),
          );
          this.syncPersistenceState();
          return runState;
        }

        const { slot, profile, worker, outcome } = item;
        runState.recordTokenUsage(outcome.tokensConsumed);
        const testTrace = [...(worker.getLastRuntimeResult()?.trace ?? [])]
          .reverse()
          .find(
            (step) =>
              step.toolName === 'mcp__mcp_local_sandbox__run_all_sandbox_tests' ||
              step.toolName === 'mcp__mcp_local_sandbox__run_sandbox_test',
          );
        if (testTrace?.resultSummary) {
          this.sandboxManager.recordExternalExecutionLog(
            runState.runId,
            runState.getActiveBranchId(),
            testTrace.resultSummary,
          );
        }

        // 检查是否触发运行期动态 Map-Reduce 扇出裂变
        if (slot.fanOutConfig) {
          const rawItems = outcome.artifact.payload[slot.fanOutConfig.itemsField];
          if (Array.isArray(rawItems) && rawItems.length > 0) {
            const spawned = runState.expandDynamicFanOut({
              parentNodeId: slot.nodeId,
              items: rawItems,
            });
            if (spawned.length > 0) {
              this.eventBus.publishNotification(
                new AgentUserNotification({
                  notificationId: `NOTIF-FANOUT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  runId: runState.runId,
                  branchId: runState.getActiveBranchId(),
                  stageId: slot.nodeId as WorkflowStageId,
                  senderRole: profile.agentId as AgentRole,
                  category: NotificationCategory.STAGE_PROGRESS,
                  title: `【动态并行裂变】${slot.slotName} 已动态生成 ${spawned.length} 个并行子任务`,
                  message: `裂变子槽位：${spawned.join(', ')}，全部完成后自动汇入 ${slot.fanOutConfig.joinIntoNodeId}`,
                  relatedSnapshotId: 'FANOUT',
                  requiresHumanAction: false,
                }),
              );
            }
          }
        }

        // 检查蓝图声明的 NEGOTIATE 边
        let negotiationEscalated = false;
        let deadlockedTurn = null;
        const negEdges = blueprint.edges.filter(
          (e) => e.kind === 'NEGOTIATE' && e.fromNodeId === slot.nodeId,
        );
        for (const negEdge of negEdges) {
          if (this.evaluateBlueprintEdgeCondition(negEdge, outcome.artifact)) {
            const targetNode = nodeById.get(negEdge.toNodeId);
            const targetAgentId = targetNode?.boundAgentId ?? negEdge.toNodeId;
            const negResult = await this.negotiationMediator.mediateChallenge({
              runId: runState.runId,
              branchId: runState.getActiveBranchId(),
              stageId: slot.nodeId as WorkflowStageId,
              challengerRole: profile.agentId as AgentRole,
              responderRole: targetAgentId as AgentRole,
              initialChallengePoint: outcome.artifact.challengeNote ?? outcome.artifact.summary,
              topic: negEdge.topic ?? `${slot.nodeId}_TO_${negEdge.toNodeId}`,
              forceDeadlockToMaxTurns: runState.scenarioHints?.forceNegotiationDeadlock === true,
            });
            runState.recordTokenUsage(negResult.totalTokensConsumed);
            negotiationEscalated = negResult.escalatedToSupervisor;
            deadlockedTurn = negResult.latestTurn;
          }
        }

        // 检查蓝图声明的 LOOP_BACK 自动打回边
        const loopEdges = blueprint.edges.filter(
          (e) => e.kind === 'LOOP_BACK' && e.fromNodeId === slot.nodeId,
        );
        let loopBackTarget: { nodeId: string; directive: string } | null = null;
        for (const loopEdge of loopEdges) {
          const loopKey = `LOOP_${loopEdge.fromNodeId}_TO_${loopEdge.toNodeId}`;
          const maxLoops = loopEdge.maxLoops ?? MAX_AUTO_REPAIRS;
          if (
            this.evaluateBlueprintEdgeCondition(loopEdge, outcome.artifact) &&
            runState.getAutoRepairCount(loopKey) < maxLoops
          ) {
            const round = runState.recordAutoRepair(loopKey);
            loopBackTarget = {
              nodeId: loopEdge.toNodeId,
              directive: `[${slot.slotName} 自动打回第 ${round} 轮] ${outcome.artifact.summary}`,
            };
            break;
          }
        }

        const forceHumanGate =
          slot.gatePolicy.mode === 'FORCE_HUMAN_GATE' ||
          slot.gatePolicy.lowRiskAction === 'BLOCK_FOR_HUMAN';
        const riskVerdict = this.riskPipeline.evaluate(
          new RiskEvaluationContext({
            stageId: slot.nodeId as WorkflowStageId,
            proposal: runState.proposal,
            artifact: outcome.artifact,
            scopeDiff: outcome.scopeDiffReport,
            negotiationEscalated,
            forceHumanGateForStage: forceHumanGate,
          }),
        );

        const shouldBlockForHuman =
          !loopBackTarget &&
          (riskVerdict.gateAction === GateActionType.BLOCK_FOR_CONFLICT_ARBITRATION ||
            riskVerdict.gateAction === GateActionType.BLOCK_FOR_HUMAN_VERIFICATION);

        const parentSnapshot = runState.getLatestSnapshotOnActiveBranch();
        const snapshot = new StageSnapshotMemento({
          snapshotId: `SNAP-${slot.nodeId}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          runId: runState.runId,
          parentSnapshotId: parentSnapshot ? parentSnapshot.snapshotId : null,
          branchId: runState.getActiveBranchId(),
          stageId: slot.nodeId as WorkflowStageId,
          agentRole: profile.agentId as AgentRole,
          modelUsed: outcome.modelUsed,
          artifact: outcome.artifact,
          riskScore: riskVerdict.riskScore,
          riskLevel: riskVerdict.riskLevel,
          riskReasons: riskVerdict.reasons,
          gateAction: riskVerdict.gateAction,
          scopeDiffReport: outcome.scopeDiffReport,
          cacheHit: outcome.cacheHit,
          retryCount: outcome.retryCount,
          tokensConsumed: outcome.tokensConsumed,
          dialogueTurns: outcome.dialogueTurns,
          initialState: shouldBlockForHuman
            ? SnapshotLifecycleState.PENDING_HUMAN_GATE
            : SnapshotLifecycleState.AUTO_APPROVED_LOW_RISK,
        });
        runState.appendSnapshot(snapshot);

        if (loopBackTarget) {
          const forkOutcome = this.forkBranchWithSandboxInheritance(
            runState,
            loopBackTarget.nodeId as WorkflowStageId,
            loopBackTarget.directive,
            true,
          );
          const targetAgentId = nodeById.get(loopBackTarget.nodeId)?.boundAgentId ?? undefined;
          this.auditLedger.registerRejectionLesson(
            loopBackTarget.nodeId as WorkflowStageId,
            loopBackTarget.directive,
            targetAgentId,
          );
          this.eventBus.publishNotification(
            new AgentUserNotification({
              notificationId: `NOTIF-LOOP-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              runId: runState.runId,
              branchId: forkOutcome.newBranchId,
              stageId: loopBackTarget.nodeId as WorkflowStageId,
              senderRole: profile.agentId as AgentRole,
              category: NotificationCategory.ROLLBACK_EXECUTED,
              title: `【工作流自动打回】${slot.slotName} 退回至 ${nodeById.get(loopBackTarget.nodeId)?.slotName ?? loopBackTarget.nodeId}`,
              message: loopBackTarget.directive,
              relatedSnapshotId: forkOutcome.forkedFromParentSnapshotId ?? snapshot.snapshotId,
              requiresHumanAction: false,
            }),
          );
          triggeredLoopBack = true;
          break;
        }

        if (shouldBlockForHuman) {
          runState.setNodeStatus(slot.nodeId, 'PENDING_HUMAN_GATE');
          anyPausedForHuman = true;
          this.publishSnapshotGateEvent({
            snapshot,
            lifecycleState: SnapshotLifecycleState.PENDING_HUMAN_GATE,
            headline: `岗位 [${slot.slotName}] 暂停等待人工签核（风险分 ${snapshot.riskScore}/100）`,
          });
          if (
            riskVerdict.gateAction === GateActionType.BLOCK_FOR_CONFLICT_ARBITRATION &&
            deadlockedTurn !== null
          ) {
            this.supervisorAgent.executeCommand(
              new EscalateConflictToHumanCommand({
                eventBus: this.eventBus,
                snapshot,
                deadlockedTurn,
              }),
            );
          } else {
            this.supervisorAgent.notifyHumanVerificationRequired(snapshot);
          }
        } else {
          runState.setNodeStatus(slot.nodeId, 'COMPLETED');
          this.auditLedger.recordDecision(
            new HumanDecisionRecord({
              decisionId: `DEC-AUTO-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              runId: runState.runId,
              snapshotId: snapshot.snapshotId,
              branchId: snapshot.branchId,
              stageId: snapshot.stageId,
              reviewerActor: 'SYSTEM_RISK_POLICY_ENGINE (Low-Risk Auto-Pass)',
              verdict: DecisionVerdict.AUTO_PASS_LOW_RISK,
              comment: `岗位 [${slot.slotName}] 低风险自动放行并留存审计轨迹`,
            }),
          );
          this.publishSnapshotGateEvent({
            snapshot,
            lifecycleState: SnapshotLifecycleState.AUTO_APPROVED_LOW_RISK,
            headline: `岗位 [${slot.slotName}] 低风险自动放行`,
          });
          this.supervisorAgent.notifyLowRiskAutoPassed(snapshot);
        }
      }

      if (triggeredLoopBack) {
        this.syncPersistenceState();
        continue;
      }
      if (anyPausedForHuman) {
        runState.setStatus('PAUSED_AT_HUMAN_GATE');
        break;
      }
    }

    if (runState.areAllBlueprintNodesCompleted() && runState.getStatus() !== 'COMPLETED') {
      runState.setStatus('COMPLETED');
      this.onRunReachedTerminalState(runState);
    }

    this.syncPersistenceState();
    return runState;
  }

  private forkBranchWithSandboxInheritance(
    runState: WorkflowRunState,
    targetStageId: WorkflowStageId,
    directive: string,
    appendIncrementalHint = false,
  ): {
    readonly newBranchId: string;
    readonly previousBranchId: string;
    readonly forkedFromParentSnapshotId: string | null;
    readonly supersededSnapshotIds: ReadonlyArray<string>;
    readonly copiedFiles: number;
  } {
    const previousBranchId = runState.getActiveBranchId();
    const existingCount = this.sandboxManager.getWorkspaceSummary(runState.runId, previousBranchId)
      .generatedFiles.length;
    const effectiveDirective =
      appendIncrementalHint && existingCount > 0
        ? `${directive}\n【沙箱已继承上一分支的 ${existingCount} 个已有文件，请先调用 list_files 核对并仅做增量补齐/修复，严禁推倒重写全部已有模块】`
        : directive;
    const forkOutcome = runState.forkAndRollbackToStage(targetStageId, effectiveDirective);
    const copiedFiles = this.sandboxManager.copyWorkspaceFiles(
      runState.runId,
      previousBranchId,
      forkOutcome.newBranchId,
    );
    return {
      ...forkOutcome,
      copiedFiles,
    };
  }

  /**
   * P0-4：按 runId 隔离的异步互斥锁（Promise 链排队），确保同一运行实例的推进/签核/回退/重试串行执行，
   * 避免并发请求交错篡改快照状态机；内部委托必须调用 *Unlocked 方法以免锁重入死锁。
   */
  private async withRunLock<T>(runId: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.runExecutionLocks.get(runId) ?? Promise.resolve();
    let releaseCurrent!: () => void;
    const currentGate = new Promise<void>((resolve) => {
      releaseCurrent = resolve;
    });
    const currentTail = previous.then(() => currentGate);
    this.runExecutionLocks.set(runId, currentTail);
    await previous;
    try {
      return await operation();
    } finally {
      releaseCurrent();
      if (this.runExecutionLocks.get(runId) === currentTail) {
        this.runExecutionLocks.delete(runId);
      }
    }
  }

  /**
   * 步骤 4：轻量 LLM 意图分析——针对本提案推断动态上下文需求（静态 STAGE_CONTEXT_NEEDS 之外）。
   * 防线：①仅在线时执行（离线零调用）；②类型必须命中 ALL_CONTEXT_NEED_TYPES 白名单（枚举外丢弃，注入拦截）；
   * ③一律 required=false（动态增强不阻塞流水线）+ 上限 3 条。
   */
  private async inferDynamicContextNeeds(
    runState: WorkflowRunState,
    currentStageId: WorkflowStageId,
  ): Promise<ReadonlyArray<ContextNeed>> {
    if (process.env.LITELLM_ENABLE_LIVE_HTTP !== 'true') {
      return [];
    }
    const plannerSystem =
      '你是研发流水线的上下文规划器。判断当前阶段除了标准配置外，还需要哪些外部知识。仅输出一个 JSON 对象。';
    const plannerUser = JSON.stringify({
      stageId: currentStageId,
      提案: runState.proposal.toSerializableRecord(),
      可选知识类型目录: [...ALL_CONTEXT_NEED_TYPES],
      输出格式:
        '{ "needs": [ { "type": "目录中的类型", "reason": "一句话理由" } ] }（最多 3 条，无关则空数组）',
    });

    try {
      const result = await this.modelRouter.invokeChatCompletion({
        tier: ModelRoutingTier.PRIVACY_SENSITIVE_LOCAL,
        systemPrompt: plannerSystem,
        userPrompt: plannerUser,
        fallbackContentGenerator: () => '{"needs":[]}',
      });
      if (!result.usedLiveGateway) {
        return [];
      }
      const extracted = JsonExtractor.extract(result.content);
      if (!extracted.ok) {
        return [];
      }
      const parsed = extracted.value as { needs?: unknown };
      if (!Array.isArray(parsed.needs)) {
        return [];
      }
      const dynamicNeeds: ContextNeed[] = [];
      for (const item of parsed.needs.slice(0, 3)) {
        const type = String((item as { type?: unknown })?.type ?? '');
        if (ALL_CONTEXT_NEED_TYPES.has(type)) {
          dynamicNeeds.push({ type, required: false, maxTokens: 800 });
        }
      }
      return dynamicNeeds;
    } catch {
      return [];
    }
  }

  public getContextRegistry(): ToolRegistry | null {
    return this.contextRegistry;
  }

  /**
   * I3 / P1-3：run 终态钩子（COMPLETED / ABORTED / ABORTED_TOKEN_BUDGET）——
   * 触发 worktree 保留策略（保留最近 N=10 个 run，env SANDBOX_WORKTREE_RETENTION 可调）并释放该 run 的上下文缓存；
   * 活跃（RUNNING/PAUSED）与刚终态的 run 受保护，绝不误删。失败不抛出（清理属于旁路）。
   */
  private onRunReachedTerminalState(runState: WorkflowRunState): void {
    this.contextRegistry?.clearRunCache(runState.runId);
    try {
      const protectRunIds = this.stateEngine
        .getAllRuns()
        .filter((r) => r.getStatus() === 'RUNNING' || r.getStatus() === 'PAUSED_AT_HUMAN_GATE')
        .map((r) => r.runId);
      protectRunIds.push(runState.runId);
      const result = this.sandboxManager.enforceWorktreeRetention({ protectRunIds });
      if (result.removedRunIds.length > 0) {
        console.info(
          `[Retention] 已清理 ${result.removedRunIds.length} 个历史 run 的沙箱 worktree: ${result.removedRunIds.slice(0, 5).join(', ')}`,
        );
      }
    } catch (err) {
      console.warn(
        `[Retention] worktree 保留策略执行失败（不影响主流程）: ${err instanceof Error ? err.message.slice(0, 100) : err}`,
      );
    }
  }

  /**
   * 持续推进当前活跃分支的下一个阶段，直至触发高风险门禁/冲突熔断/预算或契约失败暂停。
   */
  public async continueExecutionUntilGateOrComplete(runId: string): Promise<WorkflowRunState> {
    return await this.withRunLock(runId, () =>
      this.continueExecutionUntilGateOrCompleteUnlocked(runId),
    );
  }

  private async continueExecutionUntilGateOrCompleteUnlocked(
    runId: string,
  ): Promise<WorkflowRunState> {
    const runState = this.stateEngine.getRunOrThrow(runId);
    if (runState.getBlueprintSnapshot() !== null) {
      return await this.continueBlueprintExecutionUnlocked(runState);
    }
    let terminalHookFired = false;

    while (runState.getStatus() === 'RUNNING') {
      const currentStageId = runState.getCurrentStageId();
      if (currentStageId === null) {
        runState.setStatus('COMPLETED');
        this.onRunReachedTerminalState(runState);
        terminalHookFired = true;
        break;
      }

      const workerAgent = this.agentRegistry.get(currentStageId);
      if (!workerAgent) {
        // J2：自定义节点（注册表声明、无自动执行体）= 编排检查点——广播通知后跳过推进
        const customDescriptor = AgentRegistry.default().getCustomStage(currentStageId);
        if (!customDescriptor) {
          throw new Error(`阶段 [${currentStageId}] 未注册对应的职能 Agent`);
        }
        this.eventBus.publishNotification(
          new AgentUserNotification({
            notificationId: `NOTIF-CUSTOM-CHECKPOINT-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            runId: runState.runId,
            branchId: runState.getActiveBranchId(),
            stageId: currentStageId,
            senderRole: customDescriptor.agentRole as AgentRole,
            category: NotificationCategory.STAGE_PROGRESS,
            title: `【编排检查点】${customDescriptor.displayName} 已通过（自定义节点）`,
            message: `自定义节点 [${currentStageId}] 无自动执行体（可插拔节点 J2），流水线继续推进；RBAC 门禁角色：${(AgentRegistry.default().getRequiredHumanRoles(currentStageId) ?? []).join('、')}`,
            relatedSnapshotId: 'ROOT',
            requiresHumanAction: false,
            actionOptions: [],
          }),
        );
        runState.advanceToNextStage();
        continue;
      }

      const parentSnapshot = runState.getLatestSnapshotOnActiveBranch();
      const rollbackDirective = runState.consumePendingRollbackDirective();
      const historicalLessons = await this.auditLedger.getRejectionLessonsForStage(
        currentStageId,
        `${runState.proposal.title} ${runState.proposal.summary}`,
      );

      // 步骤 4：LLM 动态上下文需求推断（离线为空数组，零调用）
      const dynamicContextNeeds = await this.inferDynamicContextNeeds(runState, currentStageId);

      // C1 + 步骤 4 + P1-3：预取并经 ContextBudgetTrimmer 裁剪后注入外部上下文
      let trimmedExternalContext: TrimmedContext | null = null;
      if (this.contextRegistry) {
        const staticNeeds = STAGE_CONTEXT_NEEDS[currentStageId] ?? [];
        const dynamicExtras = dynamicContextNeeds.filter(
          (n) => !staticNeeds.some((s) => s.type === n.type),
        );
        trimmedExternalContext = await this.contextRegistry.resolve(
          [...staticNeeds, ...dynamicExtras],
          {
            runId: runState.runId,
            stageId: currentStageId,
            proposal: runState.proposal,
            upstreamSummaries: runState.getActiveBranchSnapshots().map((s) => ({
              stageId: s.stageId,
              summary: s.artifact.summary,
            })),
          },
        );
      }

      const inputContext = new AgentExecutionInputContext({
        runId: runState.runId,
        branchId: runState.getActiveBranchId(),
        proposal: runState.proposal,
        upstreamArtifacts: runState.getApprovedUpstreamArtifactsMap(),
        historicalRejectionLessons: historicalLessons,
        humanFeedbackDirective: rollbackDirective,
        scenarioHints: runState.scenarioHints,
        tokenBudgetRemaining:
          runState.getTokenBudget() <= 0
            ? -1
            : Math.max(0, runState.getTokenBudget() - runState.getTokensUsedTotal()),
        dynamicContextNeeds,
        trimmedExternalContext,
      });

      let executionOutcome: AgentExecutionOutcome;
      try {
        executionOutcome = await workerAgent.executeStagePipeline(inputContext);
      } catch (err) {
        // D-5：契约/预算失败必须有"人可读 + 可操作"的出口，禁止打穿 HTTP（A2/B3）
        const isBudget = err instanceof TokenBudgetExceededError;
        runState.setStatus(isBudget ? 'ABORTED_TOKEN_BUDGET' : 'ABORTED');
        this.onRunReachedTerminalState(runState);
        const violations =
          err instanceof StageContractError
            ? err.violations
            : [String(err instanceof Error ? err.message : err)];
        this.eventBus.publishNotification(
          new AgentUserNotification({
            notificationId: `NOTIF-FAIL-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            runId: runState.runId,
            branchId: runState.getActiveBranchId(),
            stageId: currentStageId,
            senderRole: workerAgent.role,
            category: isBudget
              ? NotificationCategory.TOKEN_BUDGET_EXCEEDED
              : NotificationCategory.STAGE_CONTRACT_FAILED,
            title: isBudget
              ? `【Token 预算熔断】${currentStageId} 剩余预算不足`
              : `【阶段契约失败】${currentStageId} 自愈重试后仍未达标`,
            message:
              (err instanceof Error ? err.message : String(err)) +
              (violations.length > 0 ? `\n违规项：${violations.join('；')}` : ''),
            relatedSnapshotId: `RETRY:${currentStageId}:${Date.now()}`,
            requiresHumanAction: true,
            actionOptions: [
              {
                actionKey: 'RETRY_STAGE',
                label: '已排查原因，重试本阶段',
                verdict: DecisionVerdict.APPROVE,
              },
            ],
          }),
        );
        this.syncPersistenceState();
        return runState;
      }

      // B3：累计真实 Token 消耗（预算守卫在下一轮循环头/Agent 内继续生效）
      runState.recordTokenUsage(executionOutcome.tokensConsumed);

      // B2：协商路由按 DSL negotiateWithStageId 声明（PD→PM 设计质询；QA→Engineer 修复闭环）
      let negotiationEscalated = false;
      let deadlockedTurn = null;
      let autoRepairDirective: string | null = null;
      const negotiationTarget = this.dslConfig.findNegotiationTarget(currentStageId);
      const negotiationOutcome = this.evaluateStageNegotiation(
        currentStageId,
        negotiationTarget,
        runState,
        executionOutcome.artifact,
      );
      if (negotiationOutcome) {
        const negResult = await this.negotiationMediator.mediateChallenge({
          runId: runState.runId,
          branchId: runState.getActiveBranchId(),
          stageId: currentStageId,
          challengerRole: negotiationOutcome.challengerRole,
          responderRole: negotiationOutcome.responderRole,
          initialChallengePoint: negotiationOutcome.challengePoint,
          topic: negotiationOutcome.topic,
          forceDeadlockToMaxTurns: negotiationOutcome.forceDeadlock,
        });
        runState.recordTokenUsage(negResult.totalTokensConsumed);
        negotiationEscalated = negResult.escalatedToSupervisor;
        deadlockedTurn = negResult.latestTurn;

        // B2：QA 修复闭环——协商一致后自动分叉回退到 Engineer 阶段，携带约定的修复指令
        if (
          currentStageId === WorkflowStageId.STAGE_4_QA &&
          negotiationTarget === WorkflowStageId.STAGE_3B_ENGINEER &&
          negResult.consensusReached &&
          runState.getAutoRepairCount('QA_TO_ENG') < MAX_AUTO_REPAIRS
        ) {
          const repairRound = runState.recordAutoRepair('QA_TO_ENG');
          autoRepairDirective = `QA 修复第 ${repairRound} 轮：${negResult.latestTurn.responseResolution}`;
          negotiationEscalated = false;
          deadlockedTurn = null;
        }
      }

      // 根据 YAML DSL 的 gatePolicy 动态判断是否强制阻塞等待人工签核
      const forceHumanGateForStage = this.dslConfig.isForceHumanGate(currentStageId);

      const riskVerdict = this.riskPipeline.evaluate(
        new RiskEvaluationContext({
          stageId: currentStageId,
          proposal: runState.proposal,
          artifact: executionOutcome.artifact,
          scopeDiff: executionOutcome.scopeDiffReport,
          negotiationEscalated,
          forceHumanGateForStage,
        }),
      );

      const shouldBlockForHuman =
        riskVerdict.gateAction === GateActionType.BLOCK_FOR_CONFLICT_ARBITRATION ||
        riskVerdict.gateAction === GateActionType.BLOCK_FOR_HUMAN_VERIFICATION;

      const snapshot = new StageSnapshotMemento({
        snapshotId: `SNAP-${currentStageId.replace('STAGE_', '')}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        runId: runState.runId,
        parentSnapshotId: parentSnapshot ? parentSnapshot.snapshotId : null,
        branchId: runState.getActiveBranchId(),
        stageId: currentStageId,
        agentRole: workerAgent.role,
        modelUsed: executionOutcome.modelUsed,
        artifact: executionOutcome.artifact,
        riskScore: riskVerdict.riskScore,
        riskLevel: riskVerdict.riskLevel,
        riskReasons: riskVerdict.reasons,
        gateAction: riskVerdict.gateAction,
        scopeDiffReport: executionOutcome.scopeDiffReport,
        cacheHit: executionOutcome.cacheHit,
        retryCount: executionOutcome.retryCount,
        tokensConsumed: executionOutcome.tokensConsumed,
        dialogueTurns: executionOutcome.dialogueTurns,
        initialState: shouldBlockForHuman
          ? SnapshotLifecycleState.PENDING_HUMAN_GATE
          : SnapshotLifecycleState.AUTO_APPROVED_LOW_RISK,
      });

      runState.appendSnapshot(snapshot);

      // B2：QA 修复闭环——协商一致后自动分叉回退 3b 重新编码（旧 QA 快照被 SUPERSEDED，指令入审计）
      if (autoRepairDirective !== null) {
        const forkOutcome = this.forkBranchWithSandboxInheritance(
          runState,
          WorkflowStageId.STAGE_3B_ENGINEER,
          autoRepairDirective,
          true,
        );
        this.auditLedger.recordDecision(
          new HumanDecisionRecord({
            decisionId: `DEC-REPAIR-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            runId: runState.runId,
            snapshotId: forkOutcome.supersededSnapshotIds[0] ?? snapshot.snapshotId,
            branchId: forkOutcome.newBranchId,
            stageId: WorkflowStageId.STAGE_3B_ENGINEER,
            reviewerActor: `${workerAgent.role} (QA_REPAIR_LOOP)`,
            verdict: DecisionVerdict.REJECT,
            comment: `${autoRepairDirective}；旧分支 [${forkOutcome.previousBranchId}] 下游 ${forkOutcome.supersededSnapshotIds.length} 个快照已废弃`,
          }),
        );
        this.eventBus.publishNotification(
          new AgentUserNotification({
            notificationId: `NOTIF-REPAIR-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            runId: runState.runId,
            branchId: forkOutcome.newBranchId,
            stageId: WorkflowStageId.STAGE_3B_ENGINEER,
            senderRole: workerAgent.role,
            category: NotificationCategory.ROLLBACK_EXECUTED,
            title: `【QA 修复闭环】已分叉 [${forkOutcome.newBranchId}] 打回 Engineer Agent 重编码`,
            message: autoRepairDirective,
            relatedSnapshotId: forkOutcome.forkedFromParentSnapshotId ?? snapshot.snapshotId,
            requiresHumanAction: false,
          }),
        );
        this.syncPersistenceState();
        continue; // 以新分支重新进入循环（3b → QA）
      }

      if (shouldBlockForHuman) {
        runState.setStatus('PAUSED_AT_HUMAN_GATE');
        this.publishSnapshotGateEvent({
          snapshot,
          lifecycleState: SnapshotLifecycleState.PENDING_HUMAN_GATE,
          headline: `步骤 [${currentStageId}] 暂停等待人工签核/拍板（风险分 ${snapshot.riskScore}/100 · ${snapshot.riskLevel}）`,
        });
        if (
          riskVerdict.gateAction === GateActionType.BLOCK_FOR_CONFLICT_ARBITRATION &&
          deadlockedTurn !== null
        ) {
          this.supervisorAgent.executeCommand(
            new EscalateConflictToHumanCommand({
              eventBus: this.eventBus,
              snapshot,
              deadlockedTurn,
            }),
          );
        } else {
          this.supervisorAgent.notifyHumanVerificationRequired(snapshot);
        }
        break;
      }

      // 低风险自动放行：强制写入责任追踪账本并发送留痕提醒
      this.auditLedger.recordDecision(
        new HumanDecisionRecord({
          decisionId: `DEC-AUTO-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          runId: runState.runId,
          snapshotId: snapshot.snapshotId,
          branchId: snapshot.branchId,
          stageId: snapshot.stageId,
          reviewerActor: 'SYSTEM_RISK_POLICY_ENGINE (Low-Risk Auto-Pass)',
          verdict: DecisionVerdict.AUTO_PASS_LOW_RISK,
          comment: `风险评分 ${snapshot.riskScore}/100 低于阻塞阈值，自动放行并留存快照审计痕迹`,
        }),
      );
      this.publishSnapshotGateEvent({
        snapshot,
        lifecycleState: SnapshotLifecycleState.AUTO_APPROVED_LOW_RISK,
        headline: `步骤 [${currentStageId}] 低风险自动放行（风险分 ${snapshot.riskScore}/100）`,
      });
      this.supervisorAgent.notifyLowRiskAutoPassed(snapshot);
      runState.advanceToNextStage();
    }

    if (!terminalHookFired && runState.getStatus() === 'COMPLETED') {
      this.onRunReachedTerminalState(runState);
    }

    this.syncPersistenceState();
    return runState;
  }

  /** G2：统一发布门禁/签核生命周期事件及机器可读 detailPayload */
  private publishSnapshotGateEvent(params: {
    snapshot: StageSnapshotMemento;
    lifecycleState: SnapshotLifecycleState;
    headline: string;
    extraPayload?: Record<string, unknown>;
  }): void {
    this.eventBus.publishEvent(
      new WorkflowDomainEvent({
        eventId: `EVT-GATE-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        runId: params.snapshot.runId,
        branchId: params.snapshot.branchId,
        stageId: params.snapshot.stageId,
        agentRole: params.snapshot.agentRole,
        lifecycleState: params.lifecycleState,
        headline: params.headline,
        detailPayload: {
          snapshotId: params.snapshot.snapshotId,
          riskScore: params.snapshot.riskScore,
          riskLevel: params.snapshot.riskLevel,
          gateAction: params.snapshot.gateAction,
          droppedRequirementIds: [...params.snapshot.scopeDiffReport.droppedRequirementIds],
          ...(params.extraPayload ?? {}),
        },
      }),
    );
  }

  /**
   * B2 + G4：按阶段判定是否发起受限协商，并生成质询内容。
   * - PM 阶段：启用扩展同侪协商或 DSL 声明时，由 DA 核验前置埋点契约
   * - PD 阶段：UI 设计质询 PM（交互可行性冲突）
   * - Tech Spec 阶段：启用扩展同侪协商或 DSL 声明时，由 Engineer 复核接口/DDL 可实现性
   * - QA 阶段：验证失败质询 Engineer（修复闭环；超限后强制熔断上仲裁）
   */
  private evaluateStageNegotiation(
    stageId: WorkflowStageId,
    target: WorkflowStageId | null,
    runState: WorkflowRunState,
    artifact: import('../domain/contracts.ts').IDomainArtifactContract,
  ): {
    challengerRole: AgentRole;
    responderRole: AgentRole;
    challengePoint: string;
    topic: string;
    forceDeadlock: boolean;
  } | null {
    const extendedPeer = runState.scenarioHints?.enableExtendedPeerNegotiation === true;

    if (
      stageId === WorkflowStageId.STAGE_1_PM &&
      (target !== null || extendedPeer) &&
      artifact instanceof PrdArtifactContract
    ) {
      return {
        challengerRole: AgentRole.DATA_ANALYST,
        responderRole: AgentRole.PRODUCT_MANAGER,
        challengePoint: `DA 复核前置埋点契约（共 ${artifact.trackingPlanEvents.length} 个事件），确认 run_id/branch_id/actor_role 属性对齐转化归因口径`,
        topic: 'PRD_TRACKING_ALIGNMENT',
        forceDeadlock: false,
      };
    }

    if (
      stageId === WorkflowStageId.STAGE_3A_TECH_SPEC &&
      (target !== null || extendedPeer) &&
      artifact instanceof TechSpecArtifactContract
    ) {
      return {
        challengerRole: AgentRole.SOFTWARE_ENGINEER,
        responderRole: AgentRole.TECH_LEAD,
        challengePoint: `Engineer 复核架构契约（${artifact.apiContracts.length} 个 API / ${artifact.databaseDdlStatements.length} 条 DDL），确认隔离 Worktree 沙箱可无歧义编码落地`,
        topic: 'TECH_SPEC_REVIEW',
        forceDeadlock: false,
      };
    }

    if (target === null) {
      return null;
    }

    if (stageId === WorkflowStageId.STAGE_2_PD && target === WorkflowStageId.STAGE_1_PM) {
      if (
        !(artifact instanceof UiDesignArtifactContract) ||
        artifact.designChallengeNote === null
      ) {
        return null;
      }
      return {
        challengerRole: AgentRole.PRODUCT_DESIGNER,
        responderRole: AgentRole.PRODUCT_MANAGER,
        challengePoint: artifact.designChallengeNote,
        topic: 'DESIGN_REVIEW',
        forceDeadlock: runState.scenarioHints?.forceNegotiationDeadlock === true,
      };
    }

    if (stageId === WorkflowStageId.STAGE_4_QA && target === WorkflowStageId.STAGE_3B_ENGINEER) {
      if (!(artifact instanceof QaVerificationArtifactContract)) {
        return null;
      }
      const failed = !artifact.allAcceptanceCriteriaMet || artifact.securityIssuesFound > 0;
      if (!failed) {
        return null;
      }
      const repairRound = runState.getAutoRepairCount('QA_TO_ENG');
      return {
        challengerRole: AgentRole.QUALITY_ASSURANCE,
        responderRole: AgentRole.SOFTWARE_ENGINEER,
        challengePoint: `QA 验证未通过（安全漏洞 ${artifact.securityIssuesFound} 个，验收达成 ${artifact.allAcceptanceCriteriaMet}）：${artifact.summary}`,
        topic: 'QA_REPAIR',
        forceDeadlock: repairRound >= MAX_AUTO_REPAIRS,
      };
    }

    return null;
  }

  /**
   * D1：从持久化快照恢复全部运行状态（幂等，无数据时返回 false）。
   * 恢复失败（schema 不匹配/损坏）返回 false 并由调用方决定是否播种演示数据。
   */
  public restoreFromPersistence(): { restored: boolean; runIds: string[]; warnings: string[] } {
    const persisted = this.persistenceRepo.loadPersistedSnapshot();
    if (persisted) {
      this.agentConfigStore.restoreSnapshot(persisted.agentProfiles);
      this.skillRegistry.restoreSnapshot(persisted.skills);
      this.kbEngine.restoreSnapshot(persisted.knowledgeBaseSnapshot);
      this.blueprintStore.restoreSnapshot(persisted.workflowBlueprints);
      this.teamConfigStore.restoreSnapshot(persisted.teamConfigs);
      this.playgroundService.restoreEvalReports(persisted.evalReports);
    }
    const applyGovernanceConfig = (cfg: PersistedGovernanceConfig): void => {
      if (typeof cfg.maxNegotiationTurns === 'number') {
        this.negotiationMediator.setMaxNegotiationTurns(cfg.maxNegotiationTurns);
      }
      if (typeof cfg.highRiskScoreThreshold === 'number') {
        this.riskPipeline.setHighRiskThreshold(cfg.highRiskScoreThreshold);
      }
      if (typeof cfg.allowSpecialistCrossStageRollback === 'boolean') {
        this.rbacService.setAllowSpecialistCrossStageRollback(
          cfg.allowSpecialistCrossStageRollback,
        );
      }
    };
    if (persisted?.governanceConfig && (!persisted.runs || persisted.runs.length === 0)) {
      applyGovernanceConfig(persisted.governanceConfig);
    }
    if (persisted?.cacheTelemetry && (!persisted.runs || persisted.runs.length === 0)) {
      this.cacheManager.restoreTelemetryCounters(persisted.cacheTelemetry);
    }
    if (!persisted || (persisted.runs?.length ?? 0) === 0) {
      return { restored: false, runIds: [], warnings: ['无持久化数据'] };
    }
    if (persisted.schemaVersion < '1.1.0') {
      return {
        restored: false,
        runIds: [],
        warnings: [`schemaVersion ${persisted.schemaVersion} 过旧`],
      };
    }
    const reconstructor = new StateReconstructor({
      stateEngine: this.stateEngine,
      auditLedger: this.auditLedger,
      mediator: this.negotiationMediator,
      eventBus: this.eventBus,
      restoreTeamComment: (comment) => this.restoreTeamComment(comment),
      cacheManager: this.cacheManager,
      fulfillmentTracker: this.fulfillmentTracker,
      restoreGovernanceConfig: applyGovernanceConfig,
    });
    const walEntries = this.persistenceRepo.readAuditWalEntries();
    const result = reconstructor.restore(persisted, walEntries);
    for (const warning of result.warnings) {
      console.warn(`[D1 Restore] ${warning}`);
    }
    this.activeRunIdAfterRestore = result.runIds[result.runIds.length - 1] ?? null;
    return { restored: result.runIds.length > 0, runIds: result.runIds, warnings: result.warnings };
  }

  /** D1：恢复后的最新 runId（服务器以此设置 activeRunId） */
  public getRestoredActiveRunId(): string | null {
    return this.activeRunIdAfterRestore;
  }

  private syncPersistenceState(): void {
    this.persistenceRepo.persistFullState({
      runs: this.stateEngine.getAllRuns(),
      negotiationLogs: this.negotiationMediator.getNegotiationHistory(),
      humanDecisions: this.auditLedger.getHumanDecisions(),
      negativeExperienceRecords: this.auditLedger.ragEngine.getAllRecords(),
      liveEvents: this.eventBus.getEventHistory().map((e) => ({
        eventId: e.eventId,
        runId: e.runId,
        branchId: e.branchId,
        stageId: e.stageId,
        agentRole: e.agentRole,
        lifecycleState: e.lifecycleState,
        headline: e.headline,
        detailPayload: { ...e.detailPayload },
        timestampIso: e.timestampIso,
      })),
      notifications: this.eventBus.getNotificationInbox().map((n) => n.toSerializableRecord()),
      teamComments: this.teamComments.map((c) => c.toSerializableRecord()),
      auditEntries: this.auditLedger.getAuditTimeline().map((e) => ({
        entryId: e.entryId,
        runId: e.runId,
        branchId: e.branchId,
        stageId: e.stageId,
        actor: e.actor,
        actionType: e.actionType,
        summary: e.summary,
        metadata: { ...e.metadata },
        timestampIso: e.timestampIso,
      })),
      governanceConfig: {
        maxNegotiationTurns: this.negotiationMediator.getMaxNegotiationTurns(),
        highRiskScoreThreshold: this.riskPipeline.getHighRiskThreshold(),
        allowSpecialistCrossStageRollback:
          this.rbacService.isCrossStageRollbackAllowedForSpecialists(),
      },
      cacheTelemetry: this.cacheManager.getMetricsSnapshot(),
      intentTraces: this.fulfillmentTracker.getTraces().map((t) => t.toSerializableRecord()),
      agentProfiles: this.agentConfigStore.exportSnapshot(),
      skills: this.skillRegistry.exportSnapshot(),
      knowledgeBaseSnapshot: this.kbEngine.exportSnapshot(),
      workflowBlueprints: this.blueprintStore.exportSnapshot(),
      evalReports: this.playgroundService.exportEvalReports(),
      teamConfigs: this.teamConfigStore.exportSnapshot(),
    });
  }

  /** Phase 5：供服务端 API 在配置变更（Agent / KB / Skill / Blueprint）后立即落盘 */
  public persistFrameworkAssets(): void {
    this.syncPersistenceState();
  }

  /**
   * AUDIT-10：从契约失败（ABORTED）或预算超限（ABORTED_TOKEN_BUDGET）状态恢复重试当前阻塞阶段
   */
  public async retryAbortedStage(params: {
    runId: string;
    reviewerActor: string;
    actorUserId?: string;
    comment?: string;
    targetSnapshotOrRetryId?: string;
    extraTokenBudget?: number;
    impersonatedByLabel?: string;
  }): Promise<WorkflowRunState> {
    return await this.withRunLock(params.runId, () => this.retryAbortedStageUnlocked(params));
  }

  private async retryAbortedStageUnlocked(params: {
    runId: string;
    reviewerActor: string;
    actorUserId?: string;
    comment?: string;
    targetSnapshotOrRetryId?: string;
    extraTokenBudget?: number;
    impersonatedByLabel?: string;
  }): Promise<WorkflowRunState> {
    const runState = this.stateEngine.getRunOrThrow(params.runId);
    const status = runState.getStatus();
    if (status !== 'ABORTED' && status !== 'ABORTED_TOKEN_BUDGET') {
      throw new Error(`运行 [${params.runId}] 当前状态 [${status}] 无需熔断重试`);
    }
    const currentStageId = runState.getCurrentStageId();
    if (!currentStageId) {
      throw new Error(`运行 [${params.runId}] 无可重试的当前阶段`);
    }

    let effectiveReviewerLabel = params.reviewerActor;
    if (params.actorUserId) {
      const authResult = this.rbacService.assertCanApproveStageGate(
        params.actorUserId,
        currentStageId,
      );
      effectiveReviewerLabel = authResult.formattedActorLabel;
    }
    effectiveReviewerLabel = appendImpersonationAttribution(
      effectiveReviewerLabel,
      params.impersonatedByLabel,
    );

    if (status === 'ABORTED_TOKEN_BUDGET') {
      const topUp = params.extraTokenBudget ?? Math.max(1_000_000, runState.getTokenBudget());
      runState.increaseTokenBudget(topUp);
    }

    if (params.targetSnapshotOrRetryId) {
      this.eventBus.resolveNotificationBySnapshotId(params.targetSnapshotOrRetryId);
    }
    this.eventBus.resolveFailureNotificationsForStage(params.runId, currentStageId);

    const retryComment =
      params.comment?.trim() ||
      (status === 'ABORTED_TOKEN_BUDGET'
        ? `追加 Token 预算至 ${runState.getTokenBudget()} 并重试阶段 ${currentStageId}`
        : `已排查原因并重试阶段 ${currentStageId}`);

    this.auditLedger.recordDecision(
      new HumanDecisionRecord({
        decisionId: `DEC-RETRY-${Date.now()}`,
        runId: params.runId,
        snapshotId: params.targetSnapshotOrRetryId ?? `RETRY:${currentStageId}`,
        branchId: runState.getActiveBranchId(),
        stageId: currentStageId,
        reviewerActor: effectiveReviewerLabel,
        reviewerUserId: params.actorUserId,
        verdict: DecisionVerdict.APPROVE,
        comment: retryComment,
      }),
    );

    this.addTeamComment({
      runId: params.runId,
      stageId: currentStageId,
      actorUserId: params.actorUserId ?? 'user-admin-01',
      content: `[熔断重试恢复] ${retryComment}`,
      category: 'APPROVAL_NOTE',
      persist: false,
      impersonatedByLabel: params.impersonatedByLabel,
    });

    runState.setStatus('RUNNING');
    this.syncPersistenceState();
    return await this.continueExecutionUntilGateOrCompleteUnlocked(params.runId);
  }

  /**
   * 人工在前端审核门禁或冲突裁决台提交决定（批准 / 选方案 A / 选方案 B / 驳回重做）
   * 若传入 actorUserId，强制执行 RBAC 阶段专长责任人或顶层管理员权限校验。
   */
  public async submitHumanGateDecision(params: {
    runId: string;
    snapshotId: string;
    reviewerActor: string;
    actorUserId?: string;
    verdict: DecisionVerdict;
    comment: string;
    extraTokenBudget?: number;
    impersonatedByLabel?: string;
  }): Promise<WorkflowRunState> {
    return await this.withRunLock(params.runId, () => this.submitHumanGateDecisionUnlocked(params));
  }

  private async submitHumanGateDecisionUnlocked(params: {
    runId: string;
    snapshotId: string;
    reviewerActor: string;
    actorUserId?: string;
    verdict: DecisionVerdict;
    comment: string;
    extraTokenBudget?: number;
    impersonatedByLabel?: string;
  }): Promise<WorkflowRunState> {
    const runState = this.stateEngine.getRunOrThrow(params.runId);
    const snapshot = runState.findSnapshotById(params.snapshotId);
    if (!snapshot) {
      const isRetryTarget = params.snapshotId === 'ROOT' || params.snapshotId.startsWith('RETRY:');
      const status = runState.getStatus();
      const isAborted = status === 'ABORTED' || status === 'ABORTED_TOKEN_BUDGET';
      if (isRetryTarget && isAborted && params.verdict === DecisionVerdict.APPROVE) {
        return await this.retryAbortedStageUnlocked({
          runId: params.runId,
          reviewerActor: params.reviewerActor,
          actorUserId: params.actorUserId,
          comment: params.comment,
          targetSnapshotOrRetryId: params.snapshotId,
          extraTokenBudget: params.extraTokenBudget,
          impersonatedByLabel: params.impersonatedByLabel,
        });
      }
      throw new Error(`未找到待审核快照 [${params.snapshotId}]`);
    }
    if (snapshot.getState() !== SnapshotLifecycleState.PENDING_HUMAN_GATE) {
      throw new Error(
        `快照 [${params.snapshotId}] 当前状态为 [${snapshot.getState()}]，非待人工签核状态，禁止重复裁决`,
      );
    }

    let effectiveReviewerLabel = params.reviewerActor;
    if (params.actorUserId) {
      const actor = this.rbacService.getUserStrict(params.actorUserId);
      if (actor.isAdmin()) {
        const authResult = this.rbacService.assertCanApproveStageGate(
          params.actorUserId,
          snapshot.stageId,
        );
        effectiveReviewerLabel = authResult.formattedActorLabel;
      } else {
        const project = this.projectStore.findProjectByRunId(params.runId);
        const claimedSlot = project?.agents.find(
          (agent) => agent.slotId === snapshot.stageId && agent.claimedByUserId === actor.userId,
        );
        if (!claimedSlot) {
          // 走统一 RBAC 报错，保持拒绝文案一致
          this.rbacService.assertCanApproveStageGate(params.actorUserId, snapshot.stageId);
        }
        effectiveReviewerLabel = `${actor.displayName} (${claimedSlot?.slotName ?? snapshot.stageId} Agent 认领人)`;
      }
    }
    effectiveReviewerLabel = appendImpersonationAttribution(
      effectiveReviewerLabel,
      params.impersonatedByLabel,
    );

    this.auditLedger.recordDecision(
      new HumanDecisionRecord({
        decisionId: `DEC-HUMAN-${Date.now()}`,
        runId: params.runId,
        snapshotId: params.snapshotId,
        branchId: snapshot.branchId,
        stageId: snapshot.stageId,
        reviewerActor: effectiveReviewerLabel,
        reviewerUserId: params.actorUserId,
        verdict: params.verdict,
        comment: params.comment,
      }),
    );

    this.addTeamComment({
      runId: params.runId,
      stageId: snapshot.stageId,
      actorUserId: params.actorUserId ?? 'user-admin-01',
      content: `[步骤签核决定: ${params.verdict}] ${params.comment}`,
      category: params.verdict === DecisionVerdict.REJECT ? 'REVISION_REQUEST' : 'APPROVAL_NOTE',
      impersonatedByLabel: params.impersonatedByLabel,
    });

    this.eventBus.resolveNotificationBySnapshotId(params.snapshotId);

    if (
      params.verdict === DecisionVerdict.APPROVE ||
      params.verdict === DecisionVerdict.ARBITRATE_OPTION_A ||
      params.verdict === DecisionVerdict.ARBITRATE_OPTION_B
    ) {
      snapshot.transitionState(SnapshotLifecycleState.APPROVED);
      this.publishSnapshotGateEvent({
        snapshot,
        lifecycleState: SnapshotLifecycleState.APPROVED,
        headline: `[${effectiveReviewerLabel}] 已签核通过步骤 [${snapshot.stageId}]（${params.verdict}）`,
        extraPayload: {
          verdict: params.verdict,
          reviewerActor: effectiveReviewerLabel,
        },
      });
      if (runState.getBlueprintSnapshot() !== null) {
        runState.setNodeStatus(String(snapshot.stageId), 'COMPLETED');
        if (!runState.hasAnyPendingGateNode()) {
          runState.setStatus('RUNNING');
        }
        return await this.continueBlueprintExecutionUnlocked(runState);
      }
      runState.advanceToNextStage();
      return await this.continueExecutionUntilGateOrCompleteUnlocked(params.runId);
    }

    // 若人工选择驳回（REJECT），沉淀该 Agent 专属负向经验并触发 Fork 回退重做
    const rejectedSlot = runState
      .getBlueprintSnapshot()
      ?.nodes.find((n) => n.nodeId === String(snapshot.stageId));
    if (rejectedSlot?.boundAgentId) {
      this.auditLedger.registerRejectionLesson(
        snapshot.stageId,
        `[${effectiveReviewerLabel} 驳回] ${params.comment}`,
        rejectedSlot.boundAgentId,
      );
    }
    snapshot.transitionState(SnapshotLifecycleState.REJECTED);
    this.publishSnapshotGateEvent({
      snapshot,
      lifecycleState: SnapshotLifecycleState.REJECTED,
      headline: `[${effectiveReviewerLabel}] 已驳回步骤 [${snapshot.stageId}] 触发重做`,
      extraPayload: {
        verdict: params.verdict,
        reviewerActor: effectiveReviewerLabel,
      },
    });
    return await this.invokeSupervisorConversationalRollbackUnlocked({
      runId: params.runId,
      humanActor: effectiveReviewerLabel,
      actorUserId: params.actorUserId,
      dialogueInstruction: `人工门禁驳回重做：${params.comment}`,
      explicitTargetStageId: snapshot.stageId,
      impersonatedByLabel: params.impersonatedByLabel,
    });
  }

  /**
   * 人类与总管 Agent (SupervisorAgent) 对话，回退到任意指定阶段与职能 Agent 重新执行
   */
  public async invokeSupervisorConversationalRollback(params: {
    runId: string;
    humanActor: string;
    actorUserId?: string;
    dialogueInstruction: string;
    explicitTargetStageId?: WorkflowStageId;
    impersonatedByLabel?: string;
  }): Promise<WorkflowRunState> {
    return await this.withRunLock(params.runId, () =>
      this.invokeSupervisorConversationalRollbackUnlocked(params),
    );
  }

  private async invokeSupervisorConversationalRollbackUnlocked(params: {
    runId: string;
    humanActor: string;
    actorUserId?: string;
    dialogueInstruction: string;
    explicitTargetStageId?: WorkflowStageId;
    impersonatedByLabel?: string;
  }): Promise<WorkflowRunState> {
    const runState = this.stateEngine.getRunOrThrow(params.runId);
    const parsedDirective = await this.supervisorAgent.parseNaturalLanguageRollback(
      params.dialogueInstruction,
      params.explicitTargetStageId,
      runState.getStagePipeline(),
    );

    let effectiveActor = params.humanActor;
    if (params.actorUserId) {
      const user = this.rbacService.assertCanInvokeRollback(
        params.actorUserId,
        parsedDirective.targetStageId,
      );
      effectiveActor = `${user.displayName} (${user.jobTitle})`;
    }
    const attributedReviewerActor = appendImpersonationAttribution(
      `${effectiveActor} (via SupervisorAgent)`,
      params.impersonatedByLabel,
    );

    const forkOutcome = this.forkBranchWithSandboxInheritance(
      runState,
      parsedDirective.targetStageId,
      parsedDirective.cleanInstruction,
      true,
    );

    this.auditLedger.recordDecision(
      new HumanDecisionRecord({
        decisionId: `DEC-ROLLBACK-${Date.now()}`,
        runId: params.runId,
        snapshotId: forkOutcome.supersededSnapshotIds[0] ?? 'ROOT',
        branchId: forkOutcome.newBranchId,
        stageId: parsedDirective.targetStageId,
        reviewerActor: attributedReviewerActor,
        reviewerUserId: params.actorUserId,
        verdict: DecisionVerdict.SUPERVISOR_ROLLBACK,
        comment: `通过总管 Agent 对话回退至 [${parsedDirective.targetStageId} / ${parsedDirective.targetAgentRole}]，从旧分支 [${forkOutcome.previousBranchId}] 分叉创建新分支 [${forkOutcome.newBranchId}]，废弃旧快照 ${forkOutcome.supersededSnapshotIds.length} 个。指令：${parsedDirective.cleanInstruction}`,
      }),
    );

    this.addTeamComment({
      runId: params.runId,
      stageId: parsedDirective.targetStageId,
      actorUserId: params.actorUserId ?? 'user-admin-01',
      content: `[总管调度回退至本步骤 -> 新分支 ${forkOutcome.newBranchId}] 团队修改指令：${parsedDirective.cleanInstruction}`,
      category: 'REVISION_REQUEST',
      impersonatedByLabel: params.impersonatedByLabel,
    });

    this.eventBus.publishNotification(
      new AgentUserNotification({
        notificationId: `NOTIF-RB-${Date.now()}`,
        runId: params.runId,
        branchId: forkOutcome.newBranchId,
        stageId: parsedDirective.targetStageId,
        senderRole: AgentRole.SUPERVISOR,
        category: NotificationCategory.ROLLBACK_EXECUTED,
        title: `【总管回退已执行】已分叉新分支 [${forkOutcome.newBranchId}] 并唤醒 ${parsedDirective.targetAgentRole}`,
        message: `旧分支 [${forkOutcome.previousBranchId}] 下游 ${forkOutcome.supersededSnapshotIds.length} 个快照已标记为 SUPERSEDED；正在按新指令重新执行：${parsedDirective.cleanInstruction}`,
        relatedSnapshotId: forkOutcome.forkedFromParentSnapshotId ?? 'ROOT',
        requiresHumanAction: false,
      }),
    );

    return await this.continueExecutionUntilGateOrCompleteUnlocked(params.runId);
  }

  /**
   * 【最上层管理员专属】动态调整系统工作流治理参数（最大协商轮次、高风险分数阈值、跨阶段回退策略）
   */
  public updateAdminGovernanceConfig(params: {
    actorUserId: string;
    maxNegotiationTurns?: number;
    highRiskScoreThreshold?: number;
    allowSpecialistCrossStageRollback?: boolean;
  }): {
    readonly updatedBy: string;
    readonly maxNegotiationTurns: number;
    readonly highRiskScoreThreshold: number;
    readonly allowSpecialistCrossStageRollback: boolean;
  } {
    const adminUser = this.rbacService.assertIsProjectAdmin(params.actorUserId);

    if (typeof params.maxNegotiationTurns === 'number') {
      this.negotiationMediator.setMaxNegotiationTurns(params.maxNegotiationTurns);
    }
    if (typeof params.highRiskScoreThreshold === 'number') {
      this.riskPipeline.setHighRiskThreshold(params.highRiskScoreThreshold);
    }
    if (typeof params.allowSpecialistCrossStageRollback === 'boolean') {
      this.rbacService.setAllowSpecialistCrossStageRollback(
        params.allowSpecialistCrossStageRollback,
      );
    }

    this.syncPersistenceState();

    return {
      updatedBy: `${adminUser.displayName} (${adminUser.jobTitle})`,
      maxNegotiationTurns: this.negotiationMediator.getMaxNegotiationTurns(),
      highRiskScoreThreshold: this.riskPipeline.getHighRiskThreshold(),
      allowSpecialistCrossStageRollback:
        this.rbacService.isCrossStageRollbackAllowedForSpecialists(),
    };
  }

  /**
   * PM 中心全上下文对话与一句话调度入口：
   * - 人类可直接向 PM 提问项目进展、各同事产出、分歧原因与返工脉络；
   * - 也可直接一句话指挥 PM 拍板放行或转交 PD/Engineer/TechLead/QA 修改重做。
   */
  public async chatWithPmCoordinator(params: {
    runId: string;
    message: string;
    actorUserId?: string;
    impersonatedByLabel?: string;
  }): Promise<{
    readonly userMessage: PmChatMessageRecord;
    readonly pmReply: PmChatMessageRecord;
    readonly actionTaken: 'NONE' | 'GATE_DECISION' | 'DISPATCH_ROLLBACK';
    readonly stateChanged: boolean;
  }> {
    const cleanText = params.message.trim();
    if (!cleanText) {
      throw new Error('对 PM 的提问或指令不能为空');
    }

    const runState = this.stateEngine.getRunOrThrow(params.runId);
    const user = this.rbacService.getUserOrDefault(params.actorUserId ?? 'user-admin-01');
    const actorLabel = appendImpersonationAttribution(
      `${user.displayName} (${user.jobTitle})`,
      params.impersonatedByLabel,
    );

    const userMsg: PmChatMessageRecord = {
      messageId: `PMCHAT-U-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      runId: runState.runId,
      sender: 'USER',
      actorLabel: user.displayName,
      content: cleanText,
      referencedNodeIds: [],
      createdAtIso: new Date().toISOString(),
    };
    this.pmLedger.appendChatMessage(userMsg);

    const pendingNotifs = this.eventBus
      .getNotificationInbox(runState.runId)
      .filter((n) => n.requiresHumanAction && !n.isResolved());
    const activePending = pendingNotifs[0];

    const lower = cleanText.toLowerCase();
    const isQuestionForm =
      /[?？]$/.test(cleanText) ||
      /^(为什么|什么|怎么|哪|谁|目前|现在|帮我查|查看|总结|汇报|进展|情况)/.test(cleanText);

    // 意图 1：直接拍板当前卡点（如「通过」「采纳方案一」「选方案二」「放行」）
    const wantsOptionA =
      /(采用|采纳|选|同意|拍板).*方案\s*[a一1]|方案\s*[a一1]\s*(通过|放行)/i.test(cleanText);
    const wantsOptionB =
      /(采用|采纳|选|同意|拍板).*方案\s*[b二2]|方案\s*[b二2]\s*(通过|放行)/i.test(cleanText);
    const wantsApprove =
      !isQuestionForm &&
      (wantsOptionA ||
        wantsOptionB ||
        /^(通过|同意|放行|批准|确认通过|核验通过|可以继续|继续推进)/.test(cleanText));

    if (wantsApprove && activePending && !activePending.relatedSnapshotId.startsWith('RETRY:')) {
      const verdict = wantsOptionA
        ? DecisionVerdict.ARBITRATE_OPTION_A
        : wantsOptionB
          ? DecisionVerdict.ARBITRATE_OPTION_B
          : DecisionVerdict.APPROVE;
      const verdictLabel = wantsOptionA ? '采纳方案一' : wantsOptionB ? '采纳方案二' : '确认通过';
      try {
        await this.submitHumanGateDecision({
          runId: runState.runId,
          snapshotId: activePending.relatedSnapshotId,
          reviewerActor: actorLabel,
          actorUserId: params.actorUserId,
          verdict,
          comment: `通过与产品经理对话确认：${cleanText}`,
          impersonatedByLabel: params.impersonatedByLabel,
        });
        const updatedRun = this.stateEngine.getRunOrThrow(runState.runId);
        const nodes = this.pmLedger.buildCoordinationNodes({
          runState: updatedRun,
          negotiationLogs: this.negotiationMediator.getNegotiationHistory(runState.runId),
          humanDecisions: this.auditLedger.getHumanDecisions(runState.runId),
          notifications: this.eventBus.getNotificationInbox(runState.runId),
        });
        const nextPending = this.eventBus
          .getNotificationInbox(runState.runId)
          .find((n) => n.requiresHumanAction && !n.isResolved());
        const followUp =
          updatedRun.getStatus() === 'COMPLETED'
            ? '所有团队成员已经收齐并完成验收啦！'
            : nextPending
              ? `我已经把决定同步给下一位同事推进，前面还有一个新的事项等你审核确认。`
              : `我已经把你的决定同步给团队继续推进。`;
        const pmReply: PmChatMessageRecord = {
          messageId: `PMCHAT-A-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          runId: runState.runId,
          sender: 'PM_AGENT',
          actorLabel: '陈工（产品经理）',
          content: `收到！已按你的决定（${verdictLabel}）放行。${followUp}`,
          actionSummary: `已确认：${verdictLabel}`,
          referencedNodeIds: nodes.slice(-2).map((n) => n.nodeId),
          referencedStageId: updatedRun.getCurrentStageId() ?? activePending.stageId,
          createdAtIso: new Date().toISOString(),
        };
        this.pmLedger.appendChatMessage(pmReply);
        return {
          userMessage: userMsg,
          pmReply,
          actionTaken: 'GATE_DECISION',
          stateChanged: true,
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : '执行确认失败';
        const pmReply: PmChatMessageRecord = {
          messageId: `PMCHAT-A-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          runId: runState.runId,
          sender: 'PM_AGENT',
          actorLabel: '陈工（产品经理）',
          content: `我尝试帮你直接放行当前事项，但遇到了权限提醒：${reason}`,
          referencedNodeIds: [],
          referencedStageId: activePending.stageId,
          createdAtIso: new Date().toISOString(),
        };
        this.pmLedger.appendChatMessage(pmReply);
        return {
          userMessage: userMsg,
          pmReply,
          actionTaken: 'NONE',
          stateChanged: false,
        };
      }
    }

    // 意图 2：一句话让产品经理找设计师 / 工程师 / 架构师 / 测试师调整修改
    const wantsDispatchRework =
      /(回退|打回|重做|重新设计|重新编码|返工)/.test(cleanText) ||
      (!isQuestionForm &&
        /(让|找|通知|告诉|派给).*(pd|设计|林工|架构|赵工|工程|研发|刘工|qa|测试|孙工|改|调整)/i.test(
          cleanText,
        )) ||
      (!isQuestionForm && /(把.*改成|改为.*重新)/.test(lower));

    if (wantsDispatchRework) {
      try {
        await this.invokeSupervisorConversationalRollback({
          runId: runState.runId,
          humanActor: actorLabel,
          actorUserId: params.actorUserId,
          dialogueInstruction: cleanText,
          impersonatedByLabel: params.impersonatedByLabel,
        });
        const updatedRun = this.stateEngine.getRunOrThrow(runState.runId);
        const nodes = this.pmLedger.buildCoordinationNodes({
          runState: updatedRun,
          negotiationLogs: this.negotiationMediator.getNegotiationHistory(runState.runId),
          humanDecisions: this.auditLedger.getHumanDecisions(runState.runId),
          notifications: this.eventBus.getNotificationInbox(runState.runId),
        });
        const pmReply: PmChatMessageRecord = {
          messageId: `PMCHAT-A-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          runId: runState.runId,
          sender: 'PM_AGENT',
          actorLabel: '陈工（产品经理）',
          content: `明白！我已把你的修改意见转达给对应同事重新调整，之前的方案也已保留记录。你可以在左侧协作画面和下方交流记录里看到最新进展！`,
          actionSummary: '已通知团队按新意见重新调整',
          referencedNodeIds: nodes.slice(-3).map((n) => n.nodeId),
          referencedStageId: updatedRun.getCurrentStageId() ?? undefined,
          createdAtIso: new Date().toISOString(),
        };
        this.pmLedger.appendChatMessage(pmReply);
        return {
          userMessage: userMsg,
          pmReply,
          actionTaken: 'DISPATCH_ROLLBACK',
          stateChanged: true,
        };
      } catch (err) {
        const reason = err instanceof Error ? err.message : '调度失败';
        const pmReply: PmChatMessageRecord = {
          messageId: `PMCHAT-A-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          runId: runState.runId,
          sender: 'PM_AGENT',
          actorLabel: '陈工（产品经理）',
          content: `我准备把你的修改意见转达给团队调整，但遇到了校验提示：${reason}`,
          referencedNodeIds: [],
          createdAtIso: new Date().toISOString(),
        };
        this.pmLedger.appendChatMessage(pmReply);
        return {
          userMessage: userMsg,
          pmReply,
          actionTaken: 'NONE',
          stateChanged: false,
        };
      }
    }

    // 意图 3：全上下文问答——PM 基于全量工作节点上下文直接回答
    const negotiationLogs = this.negotiationMediator.getNegotiationHistory(runState.runId);
    const humanDecisions = this.auditLedger.getHumanDecisions(runState.runId);
    const notifications = this.eventBus.getNotificationInbox(runState.runId);
    const nodes = this.pmLedger.buildCoordinationNodes({
      runState,
      negotiationLogs,
      humanDecisions,
      notifications,
    });
    const sandboxSummary = this.sandboxManager.getWorkspaceSummary(
      runState.runId,
      runState.getActiveBranchId(),
    );
    const sandboxFiles = sandboxSummary?.generatedFiles ?? [];

    const offlineAnswer = this.pmLedger.buildGroundedOfflineReply({
      question: cleanText,
      runState,
      nodes,
      negotiationLogs,
      humanDecisions,
      notifications,
      sandboxFiles,
    });

    let finalReplyText = offlineAnswer.replyText;
    if (process.env.LITELLM_ENABLE_LIVE_HTTP === 'true') {
      try {
        const brief = this.pmLedger.buildPmContextBrief({
          runState,
          nodes,
          negotiationLogs,
          notifications,
          sandboxFiles,
        });
        const recentHistory = this.pmLedger
          .getChatHistory(runState.runId)
          .slice(-6)
          .map((m) => `${m.sender === 'USER' ? '用户' : 'PM'}: ${m.content}`)
          .join('\n');
        const llm = await this.modelRouter.invokeChatCompletion({
          tier: ModelRoutingTier.HIGH_REASONING_HYBRID,
          systemPrompt:
            '你是本研发工作室的项目总协调官 PM（陈工）。你掌握了与 PD 设计师、架构师、工程师、QA、数据分析师之间的全部沟通记录与交付物。请用自然、温暖、简洁且专业的中文第一人称回答用户，严禁编造不存在的文件或结论。',
          userPrompt: `【项目全量上下文】\n${brief}\n\n【近期对话】\n${recentHistory}\n\n【用户刚刚问】\n${cleanText}`,
          fallbackContentGenerator: () => offlineAnswer.replyText,
        });
        if (llm.usedLiveGateway && llm.content.trim().length > 0) {
          finalReplyText = llm.content.trim();
        }
      } catch {
        // 离线或网关异常时使用 grounded 离线回答
      }
    }

    const pmReply: PmChatMessageRecord = {
      messageId: `PMCHAT-A-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      runId: runState.runId,
      sender: 'PM_AGENT',
      actorLabel: '陈工（产品经理）',
      content: finalReplyText,
      referencedNodeIds: offlineAnswer.referencedNodeIds,
      referencedStageId: offlineAnswer.referencedStageId,
      createdAtIso: new Date().toISOString(),
    };
    this.pmLedger.appendChatMessage(pmReply);

    return {
      userMessage: userMsg,
      pmReply,
      actionTaken: 'NONE',
      stateChanged: false,
    };
  }

  /**
   * 触发复盘与成本控制指标检测任务
   */
  public runRetrospectiveEvaluation(): RetrospectiveEvaluationReport {
    return this.retrospectiveRunner.executeRetrospectiveCheck();
  }

  /**
   * 组装前端多视图协同系统所需的完整实时状态快照（含共享工作流视图与当前用户的 RBAC 权限上下文）
   */
  public buildWorkbenchDashboardState(
    runId?: string,
    actorUserId = 'user-admin-01',
  ): Record<string, unknown> {
    const allRuns = this.stateEngine.getAllRuns();
    const currentUser = this.rbacService.getUserOrDefault(actorUserId);
    const visibleRuns = currentUser.isAdmin()
      ? allRuns
      : allRuns.filter((r) => r.teamId === currentUser.teamId);

    const visibleProjects = currentUser.isAdmin()
      ? this.projectStore.listProjects()
      : this.projectStore.listProjects().filter((p) => p.teamId === currentUser.teamId);
    const boundAgentIds = new Set(
      visibleProjects.flatMap((project) => project.agents.map((agent) => agent.projectAgentId)),
    );
    const boundAgentProfiles = this.agentConfigStore
      .listProfiles()
      .filter((profile) => boundAgentIds.has(profile.agentId));

    const requestedRun = runId ? this.stateEngine.getRunOrThrow(runId) : undefined;
    const targetRun = requestedRun
      ? currentUser.isAdmin() || requestedRun.teamId === currentUser.teamId
        ? requestedRun
        : visibleRuns[visibleRuns.length - 1]
      : visibleRuns[visibleRuns.length - 1];

    const projectForTarget = targetRun
      ? this.projectStore.findProjectByRunId(targetRun.runId)
      : undefined;
    const stageAccessMatrix: Record<string, StageAccessEvaluation> = {
      ...this.rbacService.evaluateAllStagesForUser(currentUser.userId),
    };
    if (projectForTarget && !currentUser.isAdmin()) {
      for (const agent of projectForTarget.agents) {
        const entry = stageAccessMatrix[agent.slotId];
        if (entry && agent.claimedByUserId === currentUser.userId) {
          stageAccessMatrix[agent.slotId] = {
            ...entry,
            canApproveOrArbitrate: true,
            isDirectDomainOwner: true,
            denialReason: null,
          };
        }
      }
    }
    const rbacContext = {
      currentUser: currentUser.toSerializableRecord(),
      roster: this.rbacService.getAllUsers().map((u) => u.toSerializableRecord()),
      stageAccessMatrix,
      allowSpecialistCrossStageRollback:
        this.rbacService.isCrossStageRollbackAllowedForSpecialists(),
    };

    const allRunsList = visibleRuns.map((r) => ({
      runId: r.runId,
      title: r.proposal.title,
      summary: r.proposal.summary,
      status: r.getStatus(),
      activeBranchId: r.getActiveBranchId(),
      workflowTemplateId: r.workflowTemplateId,
      initiatorActor: r.initiatorActor,
      teamId: r.teamId,
      teamName: r.teamName,
      currentStageId: r.getCurrentStageId(),
      completedStagesCount: r.getActiveBranchSnapshots().length,
      totalStagesCount: r.getStagePipeline().length,
      commentsCount: this.getTeamComments(r.runId).length,
      createdAtIso: r.createdAtIso,
    }));

    const retrospectiveReport = this.runRetrospectiveEvaluation();
    const workflowDslSummary = {
      workflowId: this.dslConfig.id,
      workflowName: this.dslConfig.name,
      deploymentMode: this.dslConfig.deploymentMode,
      activeTemplateFile: this.dslConfig.sourceFilePath,
      stageCount: this.dslConfig.stages.length,
      maxNegotiationTurns: this.negotiationMediator.getMaxNegotiationTurns(),
      highRiskScoreThreshold: this.riskPipeline.getHighRiskThreshold(),
      rawYamlSnapshot: this.dslConfig.rawYamlSnapshot,
    };
    const totalSnapshotsCount = allRuns.reduce((acc, r) => acc + r.getAllSnapshots().length, 0);
    const persistenceSummary = {
      storageDriver: 'Dual-Mode (Local JSONL WAL + PostgreSQL 16 pgvector SQL Sync)',
      persistedRunsCount: allRuns.length,
      persistedSnapshotsCount: totalSnapshotsCount,
      negativeExperienceLessonsCount: this.auditLedger.ragEngine.getAllRecords().length,
      lastSyncedAtIso: this.persistenceRepo.getLastSyncedAtIso(),
    };

    if (!targetRun) {
      return {
        hasActiveRun: false,
        stagePipelineOrder: this.dslConfig.getStageOrder(),
        availableTeams: DEFAULT_PROJECT_TEAMS,
        availablePlugins: this.pluginRegistry.listManifests(),
        agentProfiles: this.agentConfigStore.listCatalogProfiles(),
        boundAgentProfiles,
        workflowBlueprints: this.blueprintStore.listBlueprints(),
        skillCatalog: this.skillRegistry.listSkills(),
        knowledgeBases: this.kbEngine.listKnowledgeBases(),
        rbacContext,
        allRunsList,
        projects: visibleProjects,
        agentTeams: currentUser.isAdmin()
          ? this.projectStore.listAgentTeams()
          : this.projectStore.listAgentTeams().filter((t) => t.teamId === currentUser.teamId),
        workflowDslSummary,
        persistenceSummary,
        retrospectiveReport,
      };
    }

    const engineerReached = targetRun
      .getAllSnapshots()
      .some((snap) => snap.stageId === 'STAGE_3B_ENGINEER');
    if (projectForTarget && engineerReached) {
      this.ensureEngineerWorkspace(targetRun);
    }
    const sandboxWorkspaceSummary = this.sandboxManager.getWorkspaceSummary(
      targetRun.runId,
      targetRun.getActiveBranchId(),
    );
    const runNotifications = this.eventBus.getNotificationInbox(targetRun.runId);
    const runNegotiationLogs = this.negotiationMediator.getNegotiationHistory(targetRun.runId);
    const runHumanDecisions = this.auditLedger.getHumanDecisions(targetRun.runId);
    const pmCoordinationNodes = this.pmLedger.buildCoordinationNodes({
      runState: targetRun,
      negotiationLogs: runNegotiationLogs,
      humanDecisions: runHumanDecisions,
      notifications: runNotifications,
    });
    const pmChatHistory = this.pmLedger.getChatHistory(targetRun.runId);
    const agentDialogueThreads = this.buildAgentDialogueThreads(
      targetRun,
      runNegotiationLogs,
      runHumanDecisions,
      runNotifications,
    );

    return {
      hasActiveRun: true,
      stagePipelineOrder: targetRun.getStagePipeline(),
      availableTeams: DEFAULT_PROJECT_TEAMS,
      rbacContext,
      allRunsList,
      workflowDslSummary,
      persistenceSummary,
      sandboxWorkspaceSummary,
      project: projectForTarget,
      projects: visibleProjects,
      agentTeams: currentUser.isAdmin()
        ? this.projectStore.listAgentTeams()
        : this.projectStore.listAgentTeams().filter((t) => t.teamId === currentUser.teamId),
      run: {
        runId: targetRun.runId,
        title: targetRun.proposal.title,
        summary: targetRun.proposal.summary,
        initiatorActor: targetRun.initiatorActor,
        teamId: targetRun.teamId,
        teamName: targetRun.teamName,
        workflowTemplateId: targetRun.workflowTemplateId,
        blueprintSnapshot: targetRun.getBlueprintSnapshot(),
        nodeStates: targetRun.getNodeStatesRecord(),
        status: targetRun.getStatus(),
        activeBranchId: targetRun.getActiveBranchId(),
        branches: targetRun.getBranches(),
        currentStageId: targetRun.getCurrentStageId(),
        currentStageIndex: targetRun.getCurrentStageIndex(),
        coreRequirementIds: targetRun.proposal.coreRequirementIds,
        requirementDescriptions: targetRun.proposal.requirementDescriptions,
        involvesDatabaseMigration: targetRun.proposal.involvesDatabaseMigration,
        involvesPermissionOrPayment: targetRun.proposal.involvesPermissionOrPayment,
        snapshots: targetRun.getAllSnapshots().map((s) => s.toSerializableRecord()),
      },
      notifications: runNotifications.map((n) => ({
        notificationId: n.notificationId,
        runId: n.runId,
        branchId: n.branchId,
        stageId: n.stageId,
        senderRole: n.senderRole,
        category: n.category,
        title: n.title,
        message: n.message,
        relatedSnapshotId: n.relatedSnapshotId,
        requiresHumanAction: n.requiresHumanAction,
        resolved: n.isResolved(),
        actionOptions: n.actionOptions,
        createdAtIso: n.createdAtIso,
        accessEvaluation:
          stageAccessMatrix[n.stageId] ??
          this.rbacService.evaluateStageAccess(currentUser.userId, n.stageId),
      })),
      liveInteractionStream: this.eventBus.getEventHistory(targetRun.runId).slice(-40).reverse(),
      liveInteractionStreamTotal: this.eventBus.getEventHistory(targetRun.runId).length,
      negotiationLogs: runNegotiationLogs,
      humanDecisions: runHumanDecisions,
      teamComments: this.getTeamComments(targetRun.runId),
      negativeExperienceRecords: this.auditLedger.ragEngine.getAllRecords(),
      auditTimeline: this.auditLedger.getAuditTimeline(targetRun.runId).slice(-40).reverse(),
      pmCoordinationNodes,
      pmChatHistory,
      agentDialogueThreads,
      retrospectiveReport,
      agentProfiles: this.agentConfigStore.listCatalogProfiles(),
      boundAgentProfiles,
      availablePlugins: this.pluginRegistry.listManifests(),
      workflowBlueprints: this.blueprintStore.listBlueprints(),
      skillCatalog: this.skillRegistry.listSkills(),
      knowledgeBases: this.kbEngine.listKnowledgeBases(),
    };
  }

  /**
   * 聚合每个阶段完整的对话历史：总控派单 + Agent↔AI 提问与回复 + 同伴分歧协商 + 交付产出 + 人工拍板。
   * 对升级前落盘的历史快照，会依据真实提案与产物数据忠实还原对应对话消息，确保不编造数据。
   */
  private buildAgentDialogueThreads(
    runState: WorkflowRunState,
    negotiationLogs: ReadonlyArray<NegotiationTurnRecord>,
    humanDecisions: ReadonlyArray<HumanDecisionRecord>,
    notifications: ReadonlyArray<AgentUserNotification>,
  ): ReadonlyArray<Record<string, unknown>> {
    const pipeline = runState.getStagePipeline();
    const activeBranchId = runState.getActiveBranchId();
    const allSnapshots = runState.getAllSnapshots();
    const activeBranchSnaps = new Map<string, StageSnapshotMemento>();
    for (const snap of allSnapshots) {
      if (
        snap.branchId === activeBranchId &&
        snap.getState() !== SnapshotLifecycleState.SUPERSEDED
      ) {
        activeBranchSnaps.set(snap.stageId, snap);
      }
    }

    const reqEntries = Object.entries(runState.proposal.requirementDescriptions ?? {});
    const reqBlock =
      reqEntries.length > 0
        ? reqEntries.map(([id, desc]) => `• ${id}: ${desc}`).join('\n')
        : runState.proposal.summary;

    const blueprintNodes = runState.getBlueprintSnapshot()?.nodes ?? [];
    const blueprintNodeById = new Map(blueprintNodes.map((n) => [n.nodeId, n]));

    return pipeline.map((stageId, index) => {
      const snap = activeBranchSnaps.get(stageId) ?? null;
      const pendingNotif = notifications.find(
        (n) => n.stageId === stageId && n.requiresHumanAction && !n.isResolved(),
      );
      const bpNode = blueprintNodeById.get(stageId);
      const role =
        snap?.agentRole ??
        this.agentRegistry.get(stageId)?.role ??
        bpNode?.boundAgentId ??
        'SUPERVISOR_AGENT';

      type DialogueMsg = {
        readonly messageId: string;
        readonly stageId: string;
        readonly kind:
          | 'SUPERVISOR_DISPATCH'
          | 'AGENT_TO_AI'
          | 'AI_TO_AGENT'
          | 'CONTRACT_RETRY'
          | 'CACHE_REUSE'
          | 'PEER_NEGOTIATION'
          | 'DELIVERABLE_SUBMIT'
          | 'HUMAN_VERDICT';
        readonly senderRole: string;
        readonly receiverRole: string;
        readonly senderLabel: string;
        readonly headline: string;
        readonly body: string;
        readonly rawPayload?: string;
        readonly modelUsed?: string;
        readonly tokensConsumed?: number;
        readonly usedLiveGateway?: boolean;
        readonly snapshotId?: string;
        readonly conflictPoint?: string;
        readonly optionA?: string;
        readonly optionB?: string;
        readonly timestampIso: string;
      };

      const messages: DialogueMsg[] = [];

      if (snap && snap.dialogueTurns.length > 0) {
        for (const t of snap.dialogueTurns) {
          messages.push({
            messageId: t.turnId,
            stageId,
            kind: t.kind,
            senderRole: t.senderRole,
            receiverRole: t.receiverRole,
            senderLabel: t.senderLabel,
            headline: t.headline,
            body: t.body,
            rawPayload: t.rawPayload,
            modelUsed: t.modelUsed,
            tokensConsumed: t.tokensConsumed,
            usedLiveGateway: t.usedLiveGateway,
            timestampIso: t.timestampIso,
          });
        }
      } else if (snap) {
        const spec = STAGE_PROMPT_SPECS[stageId];
        const prevStageId = index > 0 ? pipeline[index - 1] : null;
        const prevSnap = prevStageId ? activeBranchSnaps.get(prevStageId) : null;
        messages.push({
          messageId: `HIST-DISP-${snap.snapshotId}`,
          stageId,
          kind: 'SUPERVISOR_DISPATCH',
          senderRole: AgentRole.SUPERVISOR,
          receiverRole: role,
          senderLabel: '总控 Agent (陈工)',
          headline: `总控 Agent 向 ${role} 派发第 ${index + 1} 步任务`,
          body: [
            `项目：《${runState.proposal.title}》`,
            `核心需求：\n${reqBlock}`,
            prevSnap
              ? `上游输入：${prevSnap.artifact.contractType}（${prevSnap.artifact.summary}）`
              : '上游输入：项目立项提案',
          ].join('\n'),
          timestampIso: snap.createdAtIso,
        });

        if (snap.cacheHit) {
          messages.push({
            messageId: `HIST-CACHE-${snap.snapshotId}`,
            stageId,
            kind: 'CACHE_REUSE',
            senderRole: role,
            receiverRole: 'CACHE_ENGINE',
            senderLabel: String(role),
            headline: '命中语义缓存，直接复用已验证方案',
            body: snap.artifact.summary,
            modelUsed: snap.modelUsed,
            tokensConsumed: 0,
            timestampIso: snap.createdAtIso,
          });
        } else {
          const promptPreview = spec
            ? `[System Prompt]\n${spec.systemPrompt}\n\n[Task Instruction]\n${spec.taskInstruction}`
            : `项目：《${runState.proposal.title}》\n需求：\n${reqBlock}`;
          messages.push({
            messageId: `HIST-ASK-${snap.snapshotId}`,
            stageId,
            kind: 'AGENT_TO_AI',
            senderRole: role,
            receiverRole: 'AI_MODEL',
            senderLabel: String(role),
            headline: `向 AI (${snap.modelUsed}) 发送任务提示词`,
            body: spec
              ? `任务指令：${spec.taskInstruction}`
              : `结合项目目标《${runState.proposal.title}》生成本阶段交付方案。`,
            rawPayload: promptPreview.slice(0, 4000),
            modelUsed: snap.modelUsed,
            timestampIso: snap.createdAtIso,
          });
          const keyDecisions = (snap.artifact.keyDecisions ?? [])
            .map((d) => `• ${d.decision}：${d.rationale}`)
            .join('\n');
          messages.push({
            messageId: `HIST-ANS-${snap.snapshotId}`,
            stageId,
            kind: 'AI_TO_AGENT',
            senderRole: 'AI_MODEL',
            receiverRole: role,
            senderLabel: `AI 模型 (${snap.modelUsed})`,
            headline: `AI 返回结构化方案（消耗 ${snap.tokensConsumed} Tokens）`,
            body: [
              `核心结论：${snap.artifact.summary}`,
              snap.artifact.agentRationale ? `推理依据：${snap.artifact.agentRationale}` : '',
              keyDecisions ? `关键权衡：\n${keyDecisions}` : '',
            ]
              .filter(Boolean)
              .join('\n'),
            rawPayload: JSON.stringify(snap.artifact, null, 2).slice(0, 4000),
            modelUsed: snap.modelUsed,
            tokensConsumed: snap.tokensConsumed,
            timestampIso: snap.createdAtIso,
          });
        }
      }

      // 附加该阶段同伴协商记录
      const stageNegs = negotiationLogs.filter(
        (n) =>
          n.branchId === activeBranchId && (n.challengerRole === role || n.responderRole === role),
      );
      for (const neg of stageNegs) {
        messages.push({
          messageId: `NEG-${stageId}-${neg.negotiationId}-${neg.turnIndex}`,
          stageId,
          kind: 'PEER_NEGOTIATION',
          senderRole: neg.challengerRole,
          receiverRole: neg.responderRole,
          senderLabel: `${neg.challengerRole} ↔ ${neg.responderRole}`,
          headline: `第 ${neg.turnIndex}/${neg.maxTurnsAllowed} 轮协商${neg.consensusReached ? '（达成一致）' : neg.escalatedToSupervisor ? '（上报人工拍板）' : ''}`,
          body: `${neg.challengePoint}\n回应：${neg.responseResolution}`,
          conflictPoint: neg.challengePoint,
          optionA: neg.optionAProposal,
          optionB: neg.optionBProposal,
          timestampIso: neg.createdAtIso,
        });
      }

      // 附加该阶段交付产物卡片消息
      if (snap) {
        messages.push({
          messageId: `DELIV-${snap.snapshotId}`,
          stageId,
          kind: 'DELIVERABLE_SUBMIT',
          senderRole: role,
          receiverRole: AgentRole.SUPERVISOR,
          senderLabel: String(role),
          headline: `已向总控提交「${snap.artifact.contractType}」交付物`,
          body: snap.artifact.summary,
          snapshotId: snap.snapshotId,
          modelUsed: snap.modelUsed,
          tokensConsumed: snap.tokensConsumed,
          timestampIso: snap.createdAtIso,
        });
      }

      // 附加该阶段的人类裁决消息
      const stageDecisions = humanDecisions.filter(
        (d) => d.stageId === stageId && d.branchId === activeBranchId,
      );
      for (const dec of stageDecisions) {
        messages.push({
          messageId: `DEC-${stageId}-${dec.decisionId}`,
          stageId,
          kind: 'HUMAN_VERDICT',
          senderRole: 'HUMAN',
          receiverRole: AgentRole.SUPERVISOR,
          senderLabel: dec.reviewerActor,
          headline: `确认结果：${dec.verdict}`,
          body: dec.comment,
          timestampIso: dec.createdAtIso,
        });
      }

      const status = pendingNotif
        ? 'waiting_human'
        : snap &&
            (snap.getState() === SnapshotLifecycleState.APPROVED ||
              snap.getState() === SnapshotLifecycleState.AUTO_APPROVED_LOW_RISK)
          ? 'completed'
          : snap
            ? 'active'
            : runState.getCurrentStageId() === stageId
              ? 'active'
              : 'pending';

      return {
        stageId,
        branchId: activeBranchId,
        snapshotId: snap?.snapshotId,
        agentRole: role,
        status,
        modelUsed: snap?.modelUsed,
        tokensConsumed: snap?.tokensConsumed ?? 0,
        messages,
      };
    });
  }
}
