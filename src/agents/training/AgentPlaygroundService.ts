/**
 * @file AgentPlaygroundService.ts
 * @description 单 Agent 独立培训与调试服务（Phase 5）：
 * 1. Playground 独立试跑：脱离整条工作流，单独执行某一个 Agent 的 KB + Skill + MCP ReAct 闭环，返回全链路 Trace；
 * 2. 上岗评测（Eval Runner）：批量运行该 Agent 的黄金验收用例并计算通过率，指导是否晋升为 `READY`；
 * 3. 驳回反哺 Skill 建议：聚合该 Agent 专属的历史驳回教训，生成可一键追加至 Skill 的规范条款草案。
 */

import type {
  AgentEvalCaseResult,
  AgentEvalReport,
  SkillDefinition,
} from '../../domain/agentProfile.ts';
import { DynamicJsonArtifactContract, ProjectProposalContract } from '../../domain/contracts.ts';
import { ModelRoutingTier, type WorkflowStageId } from '../../domain/enums.ts';
import { JsonExtractor } from '../prompt/JsonExtractor.ts';
import type { NegativeExperienceRagEngine } from '../../engine/NegativeExperienceRagEngine.ts';
import { WorkflowEventBus } from '../../patterns/EventBus.ts';
import { FalseConsensusGuard } from '../../patterns/FalseConsensusGuard.ts';
import type { ModelRouterGateway } from '../../patterns/ModelRouterGateway.ts';
import { IntentFulfillmentTracker } from '../../telemetry/IntentFulfillmentTracker.ts';
import { PromptCacheManager } from '../../telemetry/PromptCacheManager.ts';
import { AgentExecutionInputContext } from '../AbstractWorkerAgent.ts';
import type { AgentConfigStore } from '../config/AgentConfigStore.ts';
import { ConfigurableWorkerAgent } from '../ConfigurableWorkerAgent.ts';
import type { AcpRuntimeAdapter } from '../runtime/AcpRuntimeAdapter.ts';
import type { BuiltinAgentRuntime } from '../runtime/BuiltinAgentRuntime.ts';
import type { AgentRuntimeTraceStep } from '../runtime/IAgentRuntime.ts';
import type { SkillRegistry } from '../skills/SkillRegistry.ts';

export interface PlaygroundRunResult {
  readonly ok: boolean;
  readonly agentId: string;
  readonly agentName: string;
  readonly modelUsed: string;
  readonly usedFallbackTemplate: boolean;
  readonly artifact: Record<string, unknown> | null;
  readonly contractValid: boolean;
  readonly contractViolations: ReadonlyArray<string>;
  readonly trace: ReadonlyArray<AgentRuntimeTraceStep>;
  readonly toolsInvoked: ReadonlyArray<string>;
  readonly loadedSkills: ReadonlyArray<string>;
  readonly kbHitsCount: number;
  readonly critiquePassed?: boolean;
  readonly critiqueNotes?: ReadonlyArray<string>;
  readonly tokensConsumed: number;
  readonly costUsd: number;
  readonly durationMs: number;
  readonly error?: string;
}

export interface SkillRefinementSuggestion {
  readonly agentId: string;
  readonly lessonCount: number;
  readonly sourceLessons: ReadonlyArray<string>;
  readonly suggestedRuleMarkdown: string;
  readonly suggestedChecklistItems: ReadonlyArray<string>;
}

export class AgentPlaygroundService {
  private readonly agentConfigStore: AgentConfigStore;
  private readonly skillRegistry: SkillRegistry;
  private readonly negativeRag: NegativeExperienceRagEngine;
  private readonly modelRouter: ModelRouterGateway;
  private readonly builtinRuntime: BuiltinAgentRuntime;
  private readonly acpRuntime: AcpRuntimeAdapter;
  private readonly latestEvalReports = new Map<string, AgentEvalReport>();

  public constructor(deps: {
    agentConfigStore: AgentConfigStore;
    skillRegistry: SkillRegistry;
    negativeRag: NegativeExperienceRagEngine;
    modelRouter: ModelRouterGateway;
    builtinRuntime: BuiltinAgentRuntime;
    acpRuntime: AcpRuntimeAdapter;
  }) {
    this.agentConfigStore = deps.agentConfigStore;
    this.skillRegistry = deps.skillRegistry;
    this.negativeRag = deps.negativeRag;
    this.modelRouter = deps.modelRouter;
    this.builtinRuntime = deps.builtinRuntime;
    this.acpRuntime = deps.acpRuntime;
  }

  public async runPlaygroundTest(params: {
    agentId: string;
    slotName?: string;
    responsibilityPrompt?: string;
    title: string;
    summary: string;
    requirements: Record<string, string>;
    upstreamSummaries?: ReadonlyArray<{ readonly stageId: string; readonly summary: string }>;
    humanDirective?: string | null;
    outputSchemaOverride?: Record<string, unknown>;
  }): Promise<PlaygroundRunResult> {
    const startMs = Date.now();
    const profile = this.agentConfigStore.getProfile(params.agentId);
    if (!profile) {
      throw new Error(`未找到待调试的 Agent: [${params.agentId}]`);
    }

    const proposal = new ProjectProposalContract({
      proposalId: `PLAYGROUND-${Date.now()}`,
      title: params.title.trim() || `${profile.name} 调试任务`,
      summary: params.summary.trim() || params.title.trim(),
      requirements:
        Object.keys(params.requirements).length > 0
          ? params.requirements
          : { REQ_TEST_1: params.summary.trim() || '完成单 Agent 调试验证' },
    });

    const upstreamMap = new Map<WorkflowStageId, DynamicJsonArtifactContract>();
    for (const item of params.upstreamSummaries ?? []) {
      upstreamMap.set(
        item.stageId as WorkflowStageId,
        new DynamicJsonArtifactContract({
          stageId: item.stageId,
          producerRole: 'UPSTREAM_MOCK',
          summary: item.summary,
          coreRequirementIds: proposal.coreRequirementIds,
        }),
      );
    }

    const historicalLessons = (
      await this.negativeRag.retrieveTopKSimilarLessons({
        agentId: profile.agentId,
        queryText: `${proposal.title} ${proposal.summary}`,
        topK: 5,
      })
    ).map((l) => l.desensitizedLesson);

    const runtime = profile.runtime.type === 'acp' ? this.acpRuntime : this.builtinRuntime;
    const worker = new ConfigurableWorkerAgent({
      profile,
      nodeId: `PLAYGROUND_${profile.agentId.toUpperCase()}`,
      slotName: params.slotName?.trim() || profile.name,
      responsibilityPrompt:
        params.responsibilityPrompt?.trim() || profile.description || profile.personaSystemPrompt,
      outputSchema: params.outputSchemaOverride ?? profile.defaultOutputSchema,
      runtime,
      eventBus: new WorkflowEventBus(),
      cacheManager: new PromptCacheManager(false),
      fulfillmentTracker: new IntentFulfillmentTracker(),
      modelRouter: this.modelRouter,
      falseConsensusGuard: new FalseConsensusGuard(),
      maxExecutionRetries: 1,
      // 单 Agent 独立试跑聚焦验证当前 Agent 自身的 KB / Skill / MCP，不触发嵌套同伴委托
      maxDelegationDepth: 0,
    });

    try {
      const outcome = await worker.executeStagePipeline(
        new AgentExecutionInputContext({
          runId: `PG-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          branchId: 'playground-main',
          proposal,
          upstreamArtifacts: upstreamMap,
          historicalRejectionLessons: historicalLessons,
          humanFeedbackDirective: params.humanDirective ?? null,
        }),
        { skipCache: true },
      );

      const rt = worker.getLastRuntimeResult();
      const validation = outcome.artifact.validateContractIntegrity();

      return {
        ok: true,
        agentId: profile.agentId,
        agentName: profile.name,
        modelUsed: outcome.modelUsed,
        usedFallbackTemplate: outcome.usedFallbackTemplate,
        artifact: outcome.artifact as unknown as Record<string, unknown>,
        contractValid: validation.isValid(),
        contractViolations: validation.getViolations(),
        trace: rt?.trace ?? [],
        toolsInvoked: rt?.toolsInvoked ?? [],
        loadedSkills: rt?.loadedSkills ?? [],
        kbHitsCount: rt?.kbHitsCount ?? 0,
        critiquePassed: rt?.critiquePassed,
        critiqueNotes: rt?.critiqueNotes,
        tokensConsumed: outcome.tokensConsumed,
        costUsd: outcome.costUsd,
        durationMs: Date.now() - startMs,
      };
    } catch (err) {
      const rt = worker.getLastRuntimeResult();
      return {
        ok: false,
        agentId: profile.agentId,
        agentName: profile.name,
        modelUsed: rt?.modelIdentifier ?? 'unknown',
        usedFallbackTemplate: !rt?.usedLiveGateway,
        artifact: null,
        contractValid: false,
        contractViolations: [],
        trace: rt?.trace ?? [],
        toolsInvoked: rt?.toolsInvoked ?? [],
        loadedSkills: rt?.loadedSkills ?? [],
        kbHitsCount: rt?.kbHitsCount ?? 0,
        critiquePassed: rt?.critiquePassed,
        critiqueNotes: rt?.critiqueNotes,
        tokensConsumed: rt?.tokensConsumed ?? 0,
        costUsd: rt?.costUsd ?? 0,
        durationMs: Date.now() - startMs,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  public async runEvalSuite(agentId: string): Promise<AgentEvalReport> {
    const profile = this.agentConfigStore.getProfile(agentId);
    if (!profile) {
      throw new Error(`未找到待评测的 Agent: [${agentId}]`);
    }

    const cases =
      profile.evalCases.length > 0
        ? profile.evalCases
        : [
            {
              caseId: 'default_smoke',
              name: '基础契约冒烟验收',
              inputTitle: `${profile.name} 基础能力验证`,
              inputSummary: profile.description || '验证结构化输出与核心需求不删减',
              requirements: { REQ_SMOKE_1: `验证 ${profile.name} 按职责产出结构化结果` },
              forbiddenTerms: ['TBD', 'TODO', '暂不实现'],
            },
          ];

    const results: AgentEvalCaseResult[] = [];
    for (const c of cases) {
      const run = await this.runPlaygroundTest({
        agentId: profile.agentId,
        title: c.inputTitle,
        summary: c.inputSummary,
        requirements: { ...c.requirements },
        upstreamSummaries: c.upstreamSummaries,
        outputSchemaOverride: c.outputSchemaOverride,
      });

      const violations: string[] = [];
      if (!run.ok || !run.artifact) {
        violations.push(run.error ?? '执行未产出有效交付物');
      }
      if (!run.contractValid) {
        violations.push(...run.contractViolations);
      }

      const serialized = JSON.stringify(run.artifact ?? {});
      for (const mustTerm of c.mustIncludeTerms ?? []) {
        if (!serialized.includes(mustTerm)) {
          violations.push(`输出缺少必需关键词: [${mustTerm}]`);
        }
      }
      for (const forbid of c.forbiddenTerms ?? []) {
        if (serialized.includes(forbid)) {
          violations.push(`输出包含禁用词: [${forbid}]`);
        }
      }
      for (const expectedTool of c.expectedToolCalls ?? []) {
        if (!run.toolsInvoked.includes(expectedTool)) {
          violations.push(`未触发预期工具调用: [${expectedTool}]`);
        }
      }

      const passed = violations.length === 0;
      const score = passed ? 100 : Math.max(0, 100 - violations.length * 25);
      results.push({
        caseId: c.caseId,
        name: c.name,
        passed,
        score,
        violations,
        toolsInvoked: run.toolsInvoked,
        tokensConsumed: run.tokensConsumed,
        durationMs: run.durationMs,
      });
    }

    const passedCases = results.filter((r) => r.passed).length;
    const totalCases = results.length;
    const passRate = totalCases > 0 ? Number((passedCases / totalCases).toFixed(4)) : 0;

    const report: AgentEvalReport = {
      evalRunId: `EVAL-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      agentId: profile.agentId,
      passedCases,
      totalCases,
      passRate,
      readyRecommended: totalCases > 0 && passRate >= 0.8,
      results,
      createdAtIso: new Date().toISOString(),
    };
    this.latestEvalReports.set(profile.agentId, report);
    return report;
  }

  public getLatestEvalReport(agentId: string): AgentEvalReport | null {
    return this.latestEvalReports.get(agentId) ?? null;
  }

  public exportEvalReports(): Readonly<Record<string, AgentEvalReport>> {
    const out: Record<string, AgentEvalReport> = {};
    for (const [k, v] of this.latestEvalReports.entries()) {
      out[k] = v;
    }
    return out;
  }

  public restoreEvalReports(reports?: Readonly<Record<string, AgentEvalReport>> | null): void {
    if (!reports) {
      return;
    }
    for (const [k, v] of Object.entries(reports)) {
      this.latestEvalReports.set(k, v);
    }
  }

  /**
   * 基于该 Agent 历史被驳回的负向经验，提炼可一键固化进 Skill 的规则草案。
   */
  public suggestSkillRefinement(agentId: string): SkillRefinementSuggestion {
    const records = this.negativeRag
      .getAllRecords()
      .filter((r) => r.agentId === agentId)
      .slice(-8);

    const uniqueLessons = Array.from(
      new Set(records.map((r) => r.desensitizedLesson.trim())),
    ).filter(Boolean);
    const checklistItems = uniqueLessons.map(
      (lesson) => `避免历史驳回问题：${lesson.slice(0, 90)}`,
    );
    const markdown =
      uniqueLessons.length > 0
        ? `### 历史驳回沉淀红线（自动提炼自 ${uniqueLessons.length} 条实战反馈）\n${uniqueLessons.map((l, i) => `${i + 1}. ${l}`).join('\n')}`
        : '';

    return {
      agentId,
      lessonCount: uniqueLessons.length,
      sourceLessons: uniqueLessons,
      suggestedRuleMarkdown: markdown,
      suggestedChecklistItems: checklistItems,
    };
  }

  public applySkillRefinement(agentId: string, skillId: string): SkillDefinition {
    const skill = this.skillRegistry.getSkill(skillId);
    if (!skill) {
      throw new Error(`未找到 Skill [${skillId}]`);
    }
    const suggestion = this.suggestSkillRefinement(agentId);
    if (suggestion.lessonCount === 0) {
      return skill;
    }
    const mergedMarkdown = skill.instructionMarkdown.includes(suggestion.suggestedRuleMarkdown)
      ? skill.instructionMarkdown
      : `${skill.instructionMarkdown}\n\n${suggestion.suggestedRuleMarkdown}`.trim();
    const mergedChecklist = Array.from(
      new Set([...skill.acceptanceChecklist, ...suggestion.suggestedChecklistItems]),
    );
    return this.skillRegistry.upsertSkill({
      ...skill,
      instructionMarkdown: mergedMarkdown,
      acceptanceChecklist: mergedChecklist,
    });
  }

  /**
   * 自我进化 Harness（A/B Eval 自动调优器）：
   * 1. 先跑基线 Eval 记录 baselineReport；
   * 2. 结合失败违规项与负向驳回记录，用 LLM（或离线确定性提炼）生成候选 Skill 修订补丁；
   * 3. 临时套用候选 Skill 重跑 Eval 做 A/B 对比；
   * 4. 仅当候选通过率 >= 基线且无退化时保留（或按 autoApply 决定是否落盘），否则自动回滚原 Skill。
   */
  public async autoOptimizeAgentSkill(params: {
    agentId: string;
    targetSkillId: string;
    autoApply?: boolean;
  }): Promise<{
    readonly agentId: string;
    readonly targetSkillId: string;
    readonly baselineReport: AgentEvalReport;
    readonly candidateReport: AgentEvalReport;
    readonly deltaPassRate: number;
    readonly accepted: boolean;
    readonly applied: boolean;
    readonly diagnosis: string;
    readonly candidateSkill: SkillDefinition;
  }> {
    const profile = this.agentConfigStore.getProfile(params.agentId);
    if (!profile) {
      throw new Error(`未找到 Agent [${params.agentId}]`);
    }
    const originalSkill = this.skillRegistry.getSkill(params.targetSkillId);
    if (!originalSkill) {
      throw new Error(`未找到目标 Skill [${params.targetSkillId}]`);
    }

    const baselineReport = await this.runEvalSuite(profile.agentId);
    const failedViolations = baselineReport.results.flatMap((r) =>
      r.violations.map((v) => `[${r.name}] ${v}`),
    );
    const rejectionSuggestion = this.suggestSkillRefinement(profile.agentId);

    const llm = await this.modelRouter.invokeChatCompletion({
      tier: ModelRoutingTier.HIGH_REASONING_HYBRID,
      systemPrompt:
        '你是 Agent Skill 自动调优专家。根据基线评测失败原因与历史驳回教训，输出增强后的 Skill 指令与验收清单。仅输出 JSON：{"diagnosis":"根因诊断","addedInstructionMarkdown":"补充规范","addedChecklistItems":["新增自查项"]}',
      userPrompt: JSON.stringify({
        agentName: profile.name,
        skillName: originalSkill.name,
        currentInstruction: originalSkill.instructionMarkdown,
        currentChecklist: originalSkill.acceptanceChecklist,
        baselinePassRate: baselineReport.passRate,
        evalFailures: failedViolations,
        rejectionLessons: rejectionSuggestion.sourceLessons,
      }),
      fallbackContentGenerator: () =>
        JSON.stringify({
          diagnosis:
            failedViolations.length > 0
              ? `发现 ${failedViolations.length} 项评测违规与 ${rejectionSuggestion.lessonCount} 条历史驳回，已自动补充强约束条款`
              : `基线已达标，基于 ${rejectionSuggestion.lessonCount} 条历史反馈巩固红线条款`,
          addedInstructionMarkdown:
            [
              ...failedViolations.map((v) => `- 严禁触发违规：${v}`),
              ...rejectionSuggestion.sourceLessons.map((l) => `- 历史红线要求：${l}`),
            ].join('\n') || '- 严格按结构化契约覆盖全部核心需求项，禁止任何占位符。',
          addedChecklistItems: [
            ...failedViolations.slice(0, 3).map((v) => `已修复评测问题：${v.slice(0, 80)}`),
            ...rejectionSuggestion.suggestedChecklistItems.slice(0, 3),
          ],
        }),
    });

    const parsed = JsonExtractor.extract(llm.content);
    const obj = (parsed.ok ? parsed.value : {}) as Record<string, unknown>;
    const diagnosis = String(obj.diagnosis ?? '已完成基线失败归因与 Skill 增补');
    const addedMd = String(obj.addedInstructionMarkdown ?? '').trim();
    const addedChecks = Array.isArray(obj.addedChecklistItems)
      ? obj.addedChecklistItems.map(String).filter(Boolean)
      : [];

    const candidateSkill: SkillDefinition = {
      ...originalSkill,
      instructionMarkdown: addedMd
        ? `${originalSkill.instructionMarkdown}\n\n### 自动调优增补条款\n${addedMd}`.trim()
        : originalSkill.instructionMarkdown,
      acceptanceChecklist: Array.from(
        new Set([...originalSkill.acceptanceChecklist, ...addedChecks]),
      ),
      version: `${originalSkill.version}-opt`,
      updatedAtIso: new Date().toISOString(),
    };

    // 临时切换为候选 Skill 执行 B 组 Eval
    this.skillRegistry.upsertSkill(candidateSkill);
    let candidateReport: AgentEvalReport;
    try {
      candidateReport = await this.runEvalSuite(profile.agentId);
    } catch (err) {
      this.skillRegistry.upsertSkill(originalSkill);
      throw err;
    }

    const deltaPassRate = Number((candidateReport.passRate - baselineReport.passRate).toFixed(4));
    const accepted = candidateReport.passRate >= baselineReport.passRate;
    const shouldKeep = accepted && params.autoApply === true;

    if (!shouldKeep) {
      // 未要求自动落盘或候选出现退化 → 回滚原 Skill，仅返回 A/B 对比报告供人类确认
      this.skillRegistry.upsertSkill(originalSkill);
    }

    return {
      agentId: profile.agentId,
      targetSkillId: originalSkill.skillId,
      baselineReport,
      candidateReport,
      deltaPassRate,
      accepted,
      applied: shouldKeep,
      diagnosis,
      candidateSkill,
    };
  }
}
