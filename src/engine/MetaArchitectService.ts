/**
 * @file MetaArchitectService.ts
 * @description 自我编排元架构师（Meta-Architect Harness Agent）：
 * 输入一段自然语言业务目标，自动盘点系统现有的 `AgentConfigStore`、`SkillRegistry` 与 `AgentKnowledgeBaseEngine`：
 * 1. 自动设计完整 `WorkflowBlueprint`（包含统筹派单、并行审查、对抗协商与打回闭环边）；
 * 2. 自动为能匹配上的岗位填入已有 `READY` Agent；
 * 3. 对系统尚未培训的新岗位自动留空（`boundAgentId: null`），并输出结构化的「建议新建 Agent 配方」
 *    （人设指令 + 建议挂接的 Skill + 建议灌输的知识库主题 + 建议接入的 MCP 能力），供人类一键采纳。
 */

import type { AgentConfigStore } from '../agents/config/AgentConfigStore.ts';
import type { AgentKnowledgeBaseEngine } from '../agents/knowledge/AgentKnowledgeBaseEngine.ts';
import { JsonExtractor } from '../agents/prompt/JsonExtractor.ts';
import type { SkillRegistry } from '../agents/skills/SkillRegistry.ts';
import { ModelRoutingTier } from '../domain/enums.ts';
import {
  DEFAULT_LONG_HORIZON_TOKEN_BUDGET,
  resolveDefaultTokenBudgetLimit,
  validateWorkflowBlueprint,
  type WorkflowBlueprint,
  type WorkflowEdge,
  type WorkflowSlotNode,
} from '../domain/workflowBlueprint.ts';
import type { ModelRouterGateway } from '../patterns/ModelRouterGateway.ts';

export interface RecommendedNewAgentSpec {
  readonly forNodeId: string;
  readonly slotName: string;
  readonly suggestedAgentId: string;
  readonly suggestedName: string;
  readonly suggestedPersonaPrompt: string;
  readonly suggestedKnowledgeTopics: ReadonlyArray<string>;
  readonly suggestedSkills: ReadonlyArray<string>;
  readonly suggestedMcpCapabilities: ReadonlyArray<string>;
}

export interface MetaArchitectSynthesisResult {
  readonly blueprint: WorkflowBlueprint;
  readonly autoMatchedSlots: ReadonlyArray<{
    readonly nodeId: string;
    readonly slotName: string;
    readonly agentId: string;
    readonly agentName: string;
  }>;
  readonly recommendedNewAgents: ReadonlyArray<RecommendedNewAgentSpec>;
  readonly rationale: string;
  readonly usedLiveGateway: boolean;
  readonly tokensConsumed: number;
}

export class MetaArchitectService {
  private readonly modelRouter: ModelRouterGateway;
  private readonly agentConfigStore: AgentConfigStore;
  private readonly skillRegistry: SkillRegistry;
  private readonly kbEngine: AgentKnowledgeBaseEngine;

  public constructor(deps: {
    modelRouter: ModelRouterGateway;
    agentConfigStore: AgentConfigStore;
    skillRegistry: SkillRegistry;
    kbEngine: AgentKnowledgeBaseEngine;
  }) {
    this.modelRouter = deps.modelRouter;
    this.agentConfigStore = deps.agentConfigStore;
    this.skillRegistry = deps.skillRegistry;
    this.kbEngine = deps.kbEngine;
  }

  public async synthesizeBlueprint(params: {
    businessGoal: string;
    blueprintId?: string;
    blueprintName?: string;
    autoBindReadyAgents?: boolean;
  }): Promise<MetaArchitectSynthesisResult> {
    const goal = params.businessGoal.trim();
    if (!goal) {
      throw new Error('请描述业务目标，Meta-Architect 才能自动设计工作流蓝图');
    }

    const existingAgents = this.agentConfigStore.listCatalogProfiles({ status: 'READY' });
    const existingSkills = this.skillRegistry.listSkills();
    const existingKbs = this.kbEngine.listKnowledgeBases();
    const autoBind = params.autoBindReadyAgents !== false;

    const systemPrompt = [
      '你是企业级多智能体系统的元架构师（Meta-Architect Agent）。',
      '你的职责是根据用户的自然语言业务目标，设计一套结构清晰、支持并行分工与验收打回的自定义工作流蓝图（WorkflowBlueprint）。',
      '规则：',
      '1. 节点数建议 3-5 个（通常包含 1 个拆解统筹节点、1-2 个并行专业执行/审查节点、1 个终审汇总节点）；',
      '2. 若现有 READY Agent 中有完全胜任某槽位的，填写其 boundAgentId；若没有合适 Agent，必须把 boundAgentId 设为 null（留空占位），并在 recommendedNewAgents 中给出该空位的建设配方；',
      '3. 依赖边使用 DELEGATE（统筹派单/并行扇出）和 SEQUENCE（汇合顺序），必须构成无环 DAG；验收不通过回退使用 LOOP_BACK，分歧讨论使用 NEGOTIATE；',
      '4. nodeId 必须为大写英文下划线格式（如 SLOT_INTAKE、SLOT_COMPLIANCE）；',
      '5. 仅输出一个合法 JSON 对象，严禁 markdown 围栏或多余文字。',
    ].join('\n');

    const userPrompt = JSON.stringify({
      businessGoal: goal,
      preferredBlueprintName: params.blueprintName,
      autoBindReadyAgents: autoBind,
      availableReadyAgents: existingAgents.map((a) => ({
        agentId: a.agentId,
        name: a.name,
        description: a.description,
        capabilities: a.capabilities ?? [],
      })),
      availableSkills: existingSkills.map((s) => ({ skillId: s.skillId, name: s.name })),
      availableKnowledgeBases: existingKbs.map((k) => ({ kbId: k.kbId, name: k.name })),
      outputFormat: {
        name: '工作流中文名称',
        description: '一句话说明设计思路',
        rationale: '架构设计理由与并行/门禁考量',
        nodes: [
          {
            nodeId: 'SLOT_INTAKE',
            slotName: '岗位中文名',
            responsibilityPrompt: '具体应该怎么做',
            boundAgentId: '已有agentId或null',
            requiredCapabilities: ['标签'],
            forceHumanGate: false,
            ownerRole: '人类审批角色名',
          },
        ],
        edges: [
          {
            fromNodeId: 'SLOT_INTAKE',
            toNodeId: 'SLOT_REVIEW',
            kind: 'DELEGATE | SEQUENCE | NEGOTIATE | LOOP_BACK',
            conditionExpr: '可选条件如 artifact.passed == false',
            maxLoops: 1,
          },
        ],
        recommendedNewAgents: [
          {
            forNodeId: 'SLOT_REVIEW',
            slotName: '岗位中文名',
            suggestedAgentId: 'agent_xxx',
            suggestedName: '建议 Agent 名称',
            suggestedPersonaPrompt: '建议系统提示词',
            suggestedKnowledgeTopics: ['知识库主题'],
            suggestedSkills: ['建议技能'],
            suggestedMcpCapabilities: ['建议 MCP 能力'],
          },
        ],
      },
    });

    const llm = await this.modelRouter.invokeChatCompletion({
      tier: ModelRoutingTier.HIGH_REASONING_HYBRID,
      systemPrompt,
      userPrompt,
      fallbackContentGenerator: () =>
        JSON.stringify(
          this.buildDeterministicFallback(goal, params.blueprintName, existingAgents, autoBind),
        ),
    });

    let rawObj: Record<string, unknown>;
    const extracted = JsonExtractor.extract(llm.content);
    if (extracted.ok && extracted.value && typeof extracted.value === 'object') {
      rawObj = extracted.value as Record<string, unknown>;
    } else {
      rawObj = this.buildDeterministicFallback(
        goal,
        params.blueprintName,
        existingAgents,
        autoBind,
      );
    }

    const knownAgentMap = new Map(existingAgents.map((a) => [a.agentId, a]));
    const now = new Date().toISOString();
    const rawNodes = Array.isArray(rawObj.nodes)
      ? (rawObj.nodes as Array<Record<string, unknown>>)
      : [];

    const nodes: WorkflowSlotNode[] = [];
    const seenIds = new Set<string>();
    const autoMatchedSlots: Array<{
      nodeId: string;
      slotName: string;
      agentId: string;
      agentName: string;
    }> = [];

    for (let i = 0; i < rawNodes.length; i += 1) {
      const rn = rawNodes[i];
      const cleanId =
        String(rn.nodeId ?? `SLOT_${i + 1}`)
          .trim()
          .toUpperCase()
          .replace(/[^A-Z0-9_]/g, '_') || `SLOT_${i + 1}`;
      const nodeId = seenIds.has(cleanId) ? `${cleanId}_${i + 1}` : cleanId;
      seenIds.add(nodeId);

      const candidateAgentId =
        autoBind && typeof rn.boundAgentId === 'string' && knownAgentMap.has(rn.boundAgentId.trim())
          ? rn.boundAgentId.trim()
          : null;
      const slotName = String(rn.slotName ?? nodeId).trim();
      if (candidateAgentId) {
        autoMatchedSlots.push({
          nodeId,
          slotName,
          agentId: candidateAgentId,
          agentName: knownAgentMap.get(candidateAgentId)!.name,
        });
      }

      const forceHuman = rn.forceHumanGate === true || i === rawNodes.length - 1;
      nodes.push({
        nodeId,
        slotName,
        responsibilityPrompt: String(rn.responsibilityPrompt ?? `承担 ${slotName} 核心职责`).trim(),
        boundAgentId: candidateAgentId,
        requiredCapabilities: Array.isArray(rn.requiredCapabilities)
          ? rn.requiredCapabilities.map(String)
          : [],
        gatePolicy: {
          mode: forceHuman ? 'FORCE_HUMAN_GATE' : 'RISK_BASED',
          lowRiskAction: forceHuman ? 'BLOCK_FOR_HUMAN' : 'AUTO_PASS_WITH_AUDIT',
          highRiskAction: 'BLOCK_FOR_HUMAN',
          ownerRole: String(rn.ownerRole ?? `${slotName} 负责人`),
        },
      });
    }

    if (nodes.length === 0) {
      const fb = this.buildDeterministicFallback(
        goal,
        params.blueprintName,
        existingAgents,
        autoBind,
      );
      return this.synthesizeBlueprintFromFallback(
        fb,
        params,
        existingAgents,
        llm.receipt.totalTokens,
      );
    }

    const rawEdges = Array.isArray(rawObj.edges)
      ? (rawObj.edges as Array<Record<string, unknown>>)
      : [];
    const edges: WorkflowEdge[] = [];
    for (let i = 0; i < rawEdges.length; i += 1) {
      const re = rawEdges[i];
      const fromId = String(re.fromNodeId ?? '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_]/g, '_');
      const toId = String(re.toNodeId ?? '')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9_]/g, '_');
      if (!seenIds.has(fromId) || !seenIds.has(toId) || fromId === toId) {
        continue;
      }
      const rawKind = String(re.kind ?? 'SEQUENCE').toUpperCase();
      const kind: WorkflowEdge['kind'] =
        rawKind === 'DELEGATE' || rawKind === 'NEGOTIATE' || rawKind === 'LOOP_BACK'
          ? rawKind
          : 'SEQUENCE';
      edges.push({
        edgeId: `arch_edge_${i + 1}_${fromId}_to_${toId}`,
        fromNodeId: fromId,
        toNodeId: toId,
        kind,
        ...(re.conditionExpr ? { conditionExpr: String(re.conditionExpr) } : {}),
        ...(kind === 'LOOP_BACK' ? { maxLoops: Number(re.maxLoops ?? 1) } : {}),
        ...(re.topic ? { topic: String(re.topic) } : {}),
      });
    }

    const blueprintId = params.blueprintId?.trim() || `wf_arch_${Date.now().toString(36)}`;
    let blueprint: WorkflowBlueprint = {
      blueprintId,
      name: params.blueprintName?.trim() || String(rawObj.name ?? `${goal.slice(0, 18)} 协同流`),
      description: String(rawObj.description ?? `由 Meta-Architect 根据目标自动编排：${goal}`),
      version: 1,
      status: nodes.some((n) => !n.boundAgentId) ? 'DRAFT' : 'READY',
      guardrails: {
        maxNegotiationTurns: 3,
        maxExecutionRetries: 1,
        tokenBudgetLimit: resolveDefaultTokenBudgetLimit(DEFAULT_LONG_HORIZON_TOKEN_BUDGET),
        enableSemanticCache: true,
        enableFalseConsensusDiffGuard: true,
        highRiskScoreThreshold: 60,
      },
      nodes,
      edges,
      createdAtIso: now,
      updatedAtIso: now,
    };

    // 若 LLM 产出的依赖边意外成环，自动降级为按节点顺序的安全无环链
    const check = validateWorkflowBlueprint(blueprint, { requireFullyBound: false });
    if (!check.valid) {
      const safeEdges: WorkflowEdge[] = [];
      for (let i = 0; i < nodes.length - 1; i += 1) {
        safeEdges.push({
          edgeId: `safe_seq_${i + 1}`,
          fromNodeId: nodes[i].nodeId,
          toNodeId: nodes[i + 1].nodeId,
          kind: 'SEQUENCE',
        });
      }
      blueprint = { ...blueprint, edges: safeEdges };
    }

    const rawRecs = Array.isArray(rawObj.recommendedNewAgents)
      ? (rawObj.recommendedNewAgents as Array<Record<string, unknown>>)
      : [];
    const recommendedNewAgents: RecommendedNewAgentSpec[] = nodes
      .filter((n) => !n.boundAgentId)
      .map((unboundNode) => {
        const matched = rawRecs.find(
          (r) =>
            String(r.forNodeId ?? '')
              .trim()
              .toUpperCase() === unboundNode.nodeId,
        );
        return {
          forNodeId: unboundNode.nodeId,
          slotName: unboundNode.slotName,
          suggestedAgentId: String(
            matched?.suggestedAgentId ?? `agent_${unboundNode.nodeId.toLowerCase()}`,
          ),
          suggestedName: String(matched?.suggestedName ?? `${unboundNode.slotName} Agent`),
          suggestedPersonaPrompt: String(
            matched?.suggestedPersonaPrompt ??
              `你是专职【${unboundNode.slotName}】智能体，负责：${unboundNode.responsibilityPrompt}`,
          ),
          suggestedKnowledgeTopics: Array.isArray(matched?.suggestedKnowledgeTopics)
            ? matched.suggestedKnowledgeTopics.map(String)
            : [`${unboundNode.slotName}行业制度与操作手册`],
          suggestedSkills: Array.isArray(matched?.suggestedSkills)
            ? matched.suggestedSkills.map(String)
            : ['skill_evidence_grounded_review'],
          suggestedMcpCapabilities: Array.isArray(matched?.suggestedMcpCapabilities)
            ? matched.suggestedMcpCapabilities.map(String)
            : ['内部业务系统只读查询 MCP'],
        };
      });

    return {
      blueprint,
      autoMatchedSlots,
      recommendedNewAgents,
      rationale: String(
        rawObj.rationale ??
          `根据目标“${goal}”自动拆解为 ${nodes.length} 个岗位槽位与 ${blueprint.edges.length} 条分工连线，自动匹配 ${autoMatchedSlots.length} 个现有 Agent，留出 ${recommendedNewAgents.length} 个待培训新岗位空位。`,
      ),
      usedLiveGateway: llm.usedLiveGateway,
      tokensConsumed: llm.receipt.totalTokens,
    };
  }

  private buildDeterministicFallback(
    goal: string,
    preferredName: string | undefined,
    existingAgents: ReadonlyArray<{
      readonly agentId: string;
      readonly name: string;
      readonly capabilities?: ReadonlyArray<string>;
    }>,
    autoBind: boolean,
  ): Record<string, unknown> {
    const pmAgent = autoBind
      ? (existingAgents.find((a) => a.agentId === 'agent_pm')?.agentId ?? null)
      : null;
    const qaAgent = autoBind
      ? (existingAgents.find((a) => a.agentId === 'agent_qa')?.agentId ?? null)
      : null;

    return {
      name: preferredName?.trim() || `${goal.slice(0, 16)} · 自动编排工作流`,
      description: `围绕“${goal}”自动构建：1 统筹拆解 → 2 并行专业执行与合规核查 → 1 终审汇合（含自动打回）`,
      rationale:
        '采用“先拆解、再并行专业审核、最后终审签核与自动打回”的通用高可靠拓扑，已存在的统筹/质量 Agent 自动装配，领域专属岗位留空待培训。',
      nodes: [
        {
          nodeId: 'SLOT_INTAKE',
          slotName: '任务拆解与派单统筹',
          responsibilityPrompt: `围绕目标“${goal}”拆解核心要求、边界约束与交付标准，向下游并行分派任务`,
          boundAgentId: pmAgent,
          requiredCapabilities: ['product_analysis', 'intake'],
          forceHumanGate: false,
          ownerRole: '项目统筹负责人',
        },
        {
          nodeId: 'SLOT_DOMAIN_EXEC',
          slotName: '核心业务专项执行',
          responsibilityPrompt: `依据领域知识库与专业 Skill 完成“${goal}”的核心业务产出`,
          boundAgentId: null,
          requiredCapabilities: ['domain_execution'],
          forceHumanGate: false,
          ownerRole: '业务专家负责人',
        },
        {
          nodeId: 'SLOT_COMPLIANCE_CHECK',
          slotName: '风控与合规并行核查',
          responsibilityPrompt: `并行核查“${goal}”涉及的安全、权限、财务或制度红线并标注 riskFlags`,
          boundAgentId: null,
          requiredCapabilities: ['compliance', 'risk_audit'],
          forceHumanGate: false,
          ownerRole: '风控合规负责人',
        },
        {
          nodeId: 'SLOT_FINAL_GATE',
          slotName: '综合验收与终审签核',
          responsibilityPrompt:
            '汇总业务执行与合规核查结果，不达标时触发打回重做，达标后提交人工终审',
          boundAgentId: qaAgent,
          requiredCapabilities: ['qa_testing', 'final_review'],
          forceHumanGate: true,
          ownerRole: '终审决策负责人',
        },
      ],
      edges: [
        { fromNodeId: 'SLOT_INTAKE', toNodeId: 'SLOT_DOMAIN_EXEC', kind: 'DELEGATE' },
        { fromNodeId: 'SLOT_INTAKE', toNodeId: 'SLOT_COMPLIANCE_CHECK', kind: 'DELEGATE' },
        { fromNodeId: 'SLOT_DOMAIN_EXEC', toNodeId: 'SLOT_FINAL_GATE', kind: 'SEQUENCE' },
        { fromNodeId: 'SLOT_COMPLIANCE_CHECK', toNodeId: 'SLOT_FINAL_GATE', kind: 'SEQUENCE' },
        {
          fromNodeId: 'SLOT_FINAL_GATE',
          toNodeId: 'SLOT_DOMAIN_EXEC',
          kind: 'LOOP_BACK',
          conditionExpr: 'artifact.passed == false',
          maxLoops: 1,
        },
      ],
      recommendedNewAgents: [
        {
          forNodeId: 'SLOT_DOMAIN_EXEC',
          slotName: '核心业务专项执行',
          suggestedAgentId: 'agent_domain_specialist',
          suggestedName: '领域业务专家 Agent',
          suggestedPersonaPrompt: `你是专注“${goal}”的资深业务专家，先查阅领域知识库与标准 SOP，再输出结构化交付物。`,
          suggestedKnowledgeTopics: [`${goal.slice(0, 12)}业务规范手册`, '历史标杆案例库'],
          suggestedSkills: ['skill_evidence_grounded_review'],
          suggestedMcpCapabilities: ['业务台账只读查询 MCP'],
        },
        {
          forNodeId: 'SLOT_COMPLIANCE_CHECK',
          slotName: '风控与合规并行核查',
          suggestedAgentId: 'agent_compliance_auditor',
          suggestedName: '风控合规核查官 Agent',
          suggestedPersonaPrompt: `你是企业风控与合规审查官，负责对照红线制度逐项排查“${goal}”的潜在隐患。`,
          suggestedKnowledgeTopics: ['企业风控与合规红线库'],
          suggestedSkills: ['skill_security_and_compliance'],
          suggestedMcpCapabilities: ['合规规则库检索 MCP'],
        },
      ],
    };
  }

  private synthesizeBlueprintFromFallback(
    fb: Record<string, unknown>,
    params: { blueprintId?: string; blueprintName?: string },
    existingAgents: ReadonlyArray<{ readonly agentId: string; readonly name: string }>,
    tokensConsumed: number,
  ): MetaArchitectSynthesisResult {
    const now = new Date().toISOString();
    const knownMap = new Map(existingAgents.map((a) => [a.agentId, a]));
    const nodes = (fb.nodes as Array<Record<string, unknown>>).map((n) => ({
      nodeId: String(n.nodeId),
      slotName: String(n.slotName),
      responsibilityPrompt: String(n.responsibilityPrompt),
      boundAgentId: typeof n.boundAgentId === 'string' ? n.boundAgentId : null,
      gatePolicy: {
        mode: (n.forceHumanGate ? 'FORCE_HUMAN_GATE' : 'RISK_BASED') as
          'FORCE_HUMAN_GATE' | 'RISK_BASED',
        lowRiskAction: (n.forceHumanGate ? 'BLOCK_FOR_HUMAN' : 'AUTO_PASS_WITH_AUDIT') as
          'BLOCK_FOR_HUMAN' | 'AUTO_PASS_WITH_AUDIT',
        highRiskAction: 'BLOCK_FOR_HUMAN' as const,
        ownerRole: String(n.ownerRole ?? '负责人'),
      },
    }));
    const edges = (fb.edges as Array<Record<string, unknown>>).map((e, idx) => ({
      edgeId: `fb_edge_${idx + 1}`,
      fromNodeId: String(e.fromNodeId),
      toNodeId: String(e.toNodeId),
      kind: String(e.kind) as WorkflowEdge['kind'],
      ...(e.conditionExpr ? { conditionExpr: String(e.conditionExpr) } : {}),
      ...(e.maxLoops ? { maxLoops: Number(e.maxLoops) } : {}),
    }));
    const blueprint: WorkflowBlueprint = {
      blueprintId: params.blueprintId?.trim() || `wf_arch_${Date.now().toString(36)}`,
      name: String(fb.name),
      description: String(fb.description),
      version: 1,
      status: nodes.some((n) => !n.boundAgentId) ? 'DRAFT' : 'READY',
      guardrails: {
        maxNegotiationTurns: 3,
        maxExecutionRetries: 1,
        tokenBudgetLimit: resolveDefaultTokenBudgetLimit(DEFAULT_LONG_HORIZON_TOKEN_BUDGET),
        enableSemanticCache: true,
        enableFalseConsensusDiffGuard: true,
        highRiskScoreThreshold: 60,
      },
      nodes,
      edges,
      createdAtIso: now,
      updatedAtIso: now,
    };
    return {
      blueprint,
      autoMatchedSlots: nodes
        .filter((n) => n.boundAgentId && knownMap.has(n.boundAgentId))
        .map((n) => ({
          nodeId: n.nodeId,
          slotName: n.slotName,
          agentId: n.boundAgentId!,
          agentName: knownMap.get(n.boundAgentId!)!.name,
        })),
      recommendedNewAgents: (fb.recommendedNewAgents as RecommendedNewAgentSpec[]) ?? [],
      rationale: String(fb.rationale),
      usedLiveGateway: false,
      tokensConsumed,
    };
  }
}
