/**
 * @file WorkflowBlueprintStore.ts
 * @description 工作流蓝图与槽位装配仓库（Phase 4）：
 * - 支持先创建含空位（`boundAgentId: null`）的自定义工作流蓝图并保存为 `DRAFT`；
 * - 支持通过 `bindSlots` 为槽位逐一装配独立培训好的 `AgentProfile`；
 * - 自动将内置 YAML 模板（如 `enterprise_sdlc.yaml`）转换为标准 `WorkflowBlueprint` 预设，兼容旧流程。
 */

import {
  applyBindingsToBlueprint,
  DEFAULT_LONG_HORIZON_TOKEN_BUDGET,
  DEFAULT_WORKFLOW_TOKEN_BUDGET,
  resolveDefaultTokenBudgetLimit,
  validateWorkflowBlueprint,
  type WorkflowBinding,
  type WorkflowBlueprint,
  type WorkflowBlueprintValidationResult,
  type WorkflowEdge,
  type WorkflowSlotNode,
} from '../domain/workflowBlueprint.ts';
import type { AgentConfigStore } from '../agents/config/AgentConfigStore.ts';
import type { WorkflowDslConfiguration } from './WorkflowDslLoader.ts';

const DEFAULT_COORDS: ReadonlyArray<{ x: number; y: number }> = [
  { x: 50, y: 18 },
  { x: 20, y: 46 },
  { x: 80, y: 46 },
  { x: 20, y: 78 },
  { x: 50, y: 82 },
  { x: 80, y: 78 },
];

export function convertDslToBlueprint(
  dsl: WorkflowDslConfiguration,
  agentStore?: AgentConfigStore,
): WorkflowBlueprint {
  const now = new Date().toISOString();
  const nodes: WorkflowSlotNode[] = dsl.stages.map((st, idx) => {
    const matchedAgent = agentStore?.findByLegacyRole(st.agentRole);
    return {
      nodeId: st.stageId,
      slotName: st.displayName,
      responsibilityPrompt: `承担 ${st.displayName} 职责，严格遵循上游交付物契约完成本阶段输出。`,
      boundAgentId: matchedAgent?.agentId ?? null,
      gatePolicy: { ...st.gatePolicy },
      layout: DEFAULT_COORDS[idx % DEFAULT_COORDS.length],
    };
  });

  const edges: WorkflowEdge[] = [];
  for (let i = 0; i < dsl.stages.length - 1; i += 1) {
    edges.push({
      edgeId: `seq_${dsl.stages[i].stageId}_to_${dsl.stages[i + 1].stageId}`,
      fromNodeId: dsl.stages[i].stageId,
      toNodeId: dsl.stages[i + 1].stageId,
      kind: 'SEQUENCE',
    });
  }
  for (const st of dsl.stages) {
    if (st.negotiateWithStageId) {
      edges.push({
        edgeId: `neg_${st.stageId}_with_${st.negotiateWithStageId}`,
        fromNodeId: st.stageId,
        toNodeId: st.negotiateWithStageId,
        kind: 'NEGOTIATE',
        topic: `${st.stageId}_REVIEW`,
        conditionExpr: 'artifact.challengeNote != null',
      });
    }
  }

  const hasUnbound = nodes.some((n) => !n.boundAgentId);
  return {
    blueprintId: dsl.id,
    name: dsl.name,
    description: `由声明式工作流模板 [${dsl.sourceFilePath}] 自动导入的标准蓝图`,
    version: 1,
    status: hasUnbound ? 'DRAFT' : 'READY',
    isBuiltinTemplate: true,
    guardrails: { ...dsl.guardrails },
    nodes,
    edges,
    createdAtIso: now,
    updatedAtIso: now,
  };
}

export class WorkflowBlueprintStore {
  private readonly blueprints = new Map<string, WorkflowBlueprint>();

  public constructor(options?: {
    initialDsl?: WorkflowDslConfiguration;
    agentStore?: AgentConfigStore;
  }) {
    if (options?.initialDsl) {
      const builtinBp = convertDslToBlueprint(options.initialDsl, options.agentStore);
      this.blueprints.set(builtinBp.blueprintId, builtinBp);
    }
  }

  public upsertBlueprint(
    blueprint: WorkflowBlueprint,
    knownAgentIds?: ReadonlySet<string>,
  ): WorkflowBlueprint {
    const check = validateWorkflowBlueprint(blueprint, {
      requireFullyBound: false,
      knownAgentIds,
    });
    if (!check.valid) {
      throw new Error(`工作流蓝图校验失败：${check.errors.join('；')}`);
    }
    const existing = this.blueprints.get(blueprint.blueprintId);
    const now = new Date().toISOString();
    const saved: WorkflowBlueprint = {
      ...blueprint,
      status: check.unboundSlotIds.length === 0 ? 'READY' : 'DRAFT',
      version: existing ? existing.version + 1 : blueprint.version || 1,
      createdAtIso: existing?.createdAtIso ?? blueprint.createdAtIso ?? now,
      updatedAtIso: now,
    };
    this.blueprints.set(saved.blueprintId, saved);
    return saved;
  }

  public bindSlots(
    binding: WorkflowBinding,
    knownAgentIds?: ReadonlySet<string>,
  ): WorkflowBlueprint {
    const existing = this.blueprints.get(binding.blueprintId);
    if (!existing) {
      throw new Error(`未找到工作流蓝图: [${binding.blueprintId}]`);
    }
    const updated = applyBindingsToBlueprint(existing, binding);
    const check = validateWorkflowBlueprint(updated, {
      requireFullyBound: false,
      knownAgentIds,
    });
    if (!check.valid) {
      throw new Error(`槽位装配校验失败：${check.errors.join('；')}`);
    }
    this.blueprints.set(updated.blueprintId, updated);
    return updated;
  }

  public validateBlueprint(
    blueprintId: string,
    options?: {
      readonly requireFullyBound?: boolean;
      readonly knownAgentIds?: ReadonlySet<string>;
    },
  ): WorkflowBlueprintValidationResult {
    const bp = this.blueprints.get(blueprintId);
    if (!bp) {
      return {
        valid: false,
        runnable: false,
        errors: [`未找到工作流蓝图: [${blueprintId}]`],
        unboundSlotIds: [],
        topologicalOrder: [],
      };
    }
    return validateWorkflowBlueprint(bp, options);
  }

  public getBlueprint(blueprintId: string): WorkflowBlueprint | undefined {
    return this.blueprints.get(blueprintId);
  }

  public listBlueprints(): ReadonlyArray<WorkflowBlueprint> {
    return [...this.blueprints.values()];
  }

  public deleteBlueprint(blueprintId: string): boolean {
    const existing = this.blueprints.get(blueprintId);
    if (existing?.isBuiltinTemplate) {
      throw new Error(`内置预设工作流蓝图 [${blueprintId}] 不允许删除（可复制新建自定义蓝图）`);
    }
    return this.blueprints.delete(blueprintId);
  }

  public exportSnapshot(): ReadonlyArray<WorkflowBlueprint> {
    return [...this.blueprints.values()];
  }

  public restoreSnapshot(blueprints?: ReadonlyArray<WorkflowBlueprint> | null): void {
    if (!blueprints || blueprints.length === 0) {
      return;
    }
    for (const bp of blueprints) {
      this.blueprints.set(bp.blueprintId, bp);
    }
  }

  /**
   * 补充通用（非纯代码开发）内置工作流蓝图，支持科研调研、活动策划、方案评审、运营执行等任意跨职能任务。
   */
  public seedGeneralPurposeBlueprints(agentStore?: AgentConfigStore): void {
    const now = new Date().toISOString();
    const resolveAgent = (preferredId: string, fallbackId: string): string | null => {
      if (!agentStore) {
        return preferredId;
      }
      if (agentStore.getProfile(preferredId)) {
        return preferredId;
      }
      return agentStore.getProfile(fallbackId)?.agentId ?? null;
    };

    const guardrails = {
      maxNegotiationTurns: 3,
      maxExecutionRetries: 1,
      tokenBudgetLimit: resolveDefaultTokenBudgetLimit(DEFAULT_WORKFLOW_TOKEN_BUDGET),
      enableSemanticCache: true,
      enableFalseConsensusDiffGuard: true,
      highRiskScoreThreshold: 60,
    };

    const generalDelivery: WorkflowBlueprint = {
      blueprintId: 'general_project_delivery',
      name: '通用项目协作流（调研 → 策划 → 落地 → 评审）',
      description: '适用于市场活动策划、运营项目推进、产品规划、流程落地等任意非研发项目',
      version: 1,
      status: 'READY',
      isBuiltinTemplate: true,
      guardrails,
      nodes: [
        {
          nodeId: 'NODE_RESEARCH',
          slotName: '背景调研与洞察',
          responsibilityPrompt:
            '围绕项目目标收集事实背景、分析受众/参与方痛点、梳理核心约束与必须满足的关键目标项。',
          boundAgentId: resolveAgent('agent_general_researcher', 'agent_pm'),
          requiredCapabilities: ['research', 'analysis'],
          gatePolicy: {
            mode: 'RISK_BASED',
            lowRiskAction: 'AUTO_PASS_WITH_AUDIT',
            highRiskAction: 'BLOCK_FOR_HUMAN',
            ownerRole: 'PRODUCT_MANAGER',
          },
          layout: { x: 18, y: 36 },
        },
        {
          nodeId: 'NODE_STRATEGY',
          slotName: '方案策划与排期',
          responsibilityPrompt:
            '基于调研结论制定可执行整体策划案，明确分阶段动作、分工职责、关键取舍方案与验收衡量口径。',
          boundAgentId: resolveAgent('agent_general_strategist', 'agent_tech_lead'),
          requiredCapabilities: ['strategy', 'planning'],
          gatePolicy: {
            mode: 'FORCE_HUMAN_GATE',
            lowRiskAction: 'BLOCK_FOR_HUMAN',
            highRiskAction: 'BLOCK_FOR_HUMAN',
            ownerRole: 'PRODUCT_MANAGER',
          },
          layout: { x: 42, y: 26 },
        },
        {
          nodeId: 'NODE_EXECUTION',
          slotName: '核心成果撰稿与执行包',
          responsibilityPrompt:
            '依据确认的策划方案产出完整可读的最终执行文档、宣讲材料或作业细则，确保逐条对应核心诉求。',
          boundAgentId: resolveAgent('agent_general_creator', 'agent_pd'),
          requiredCapabilities: ['content_creation', 'deliverable_drafting'],
          gatePolicy: {
            mode: 'RISK_BASED',
            lowRiskAction: 'AUTO_PASS_WITH_AUDIT',
            highRiskAction: 'BLOCK_FOR_HUMAN',
            ownerRole: 'PRODUCT_DESIGNER',
          },
          layout: { x: 64, y: 66 },
        },
        {
          nodeId: 'NODE_REVIEW',
          slotName: '质量把关与复核',
          responsibilityPrompt:
            '逐条检查交付成果是否完整响应目标清单、是否存在合规/预算/遗漏风险，给出能否发布的终审意见。',
          boundAgentId: resolveAgent('agent_general_reviewer', 'agent_qa'),
          requiredCapabilities: ['quality_review', 'risk_audit'],
          gatePolicy: {
            mode: 'FORCE_HUMAN_GATE',
            lowRiskAction: 'BLOCK_FOR_HUMAN',
            highRiskAction: 'BLOCK_FOR_HUMAN',
            ownerRole: 'QUALITY_ASSURANCE',
          },
          layout: { x: 84, y: 40 },
        },
      ],
      edges: [
        {
          edgeId: 'gen_seq_1',
          fromNodeId: 'NODE_RESEARCH',
          toNodeId: 'NODE_STRATEGY',
          kind: 'SEQUENCE',
        },
        {
          edgeId: 'gen_seq_2',
          fromNodeId: 'NODE_STRATEGY',
          toNodeId: 'NODE_EXECUTION',
          kind: 'SEQUENCE',
        },
        {
          edgeId: 'gen_seq_3',
          fromNodeId: 'NODE_EXECUTION',
          toNodeId: 'NODE_REVIEW',
          kind: 'SEQUENCE',
        },
        {
          edgeId: 'gen_loop_review',
          fromNodeId: 'NODE_REVIEW',
          toNodeId: 'NODE_EXECUTION',
          kind: 'LOOP_BACK',
          conditionExpr: 'artifact.passed === false',
          maxLoops: 1,
        },
      ],
      createdAtIso: now,
      updatedAtIso: now,
    };

    const researchDecision: WorkflowBlueprint = {
      blueprintId: 'research_and_decision',
      name: '深度调研与决策报告流（情报调研 → 方案推演 → 风险复核）',
      description: '适用于行业调研、立项评估、采购选型、政策合规分析与专题决策汇报',
      version: 1,
      status: 'READY',
      isBuiltinTemplate: true,
      guardrails,
      nodes: [
        {
          nodeId: 'NODE_INTEL',
          slotName: '情报收集与事实核验',
          responsibilityPrompt:
            '针对议题整理关键事实、对标维度、数据口径与已知约束条件，并明确列出仍需关注的不确定点。',
          boundAgentId: resolveAgent('agent_general_researcher', 'agent_pm'),
          requiredCapabilities: ['research', 'analysis'],
          gatePolicy: {
            mode: 'RISK_BASED',
            lowRiskAction: 'AUTO_PASS_WITH_AUDIT',
            highRiskAction: 'BLOCK_FOR_HUMAN',
            ownerRole: 'PRODUCT_MANAGER',
          },
          layout: { x: 20, y: 42 },
        },
        {
          nodeId: 'NODE_PROPOSAL',
          slotName: '多方案推演与建议',
          responsibilityPrompt:
            '给出至少两种备选路径并做利弊与成本对比，明确给出推荐结论与具体落地步骤。',
          boundAgentId: resolveAgent('agent_general_strategist', 'agent_tech_lead'),
          requiredCapabilities: ['strategy', 'planning'],
          gatePolicy: {
            mode: 'RISK_BASED',
            lowRiskAction: 'AUTO_PASS_WITH_AUDIT',
            highRiskAction: 'BLOCK_FOR_HUMAN',
            ownerRole: 'PRODUCT_MANAGER',
          },
          layout: { x: 52, y: 26 },
        },
        {
          nodeId: 'NODE_RISK_REVIEW',
          slotName: '决策风控终审',
          responsibilityPrompt:
            '对推荐结论进行反向压力测试、排查合规与实施障碍，形成可供管理层拍板的终审纪要。',
          boundAgentId: resolveAgent('agent_general_reviewer', 'agent_qa'),
          requiredCapabilities: ['quality_review', 'risk_audit'],
          gatePolicy: {
            mode: 'FORCE_HUMAN_GATE',
            lowRiskAction: 'BLOCK_FOR_HUMAN',
            highRiskAction: 'BLOCK_FOR_HUMAN',
            ownerRole: 'QUALITY_ASSURANCE',
          },
          layout: { x: 82, y: 58 },
        },
      ],
      edges: [
        {
          edgeId: 'rd_seq_1',
          fromNodeId: 'NODE_INTEL',
          toNodeId: 'NODE_PROPOSAL',
          kind: 'SEQUENCE',
        },
        {
          edgeId: 'rd_seq_2',
          fromNodeId: 'NODE_PROPOSAL',
          toNodeId: 'NODE_RISK_REVIEW',
          kind: 'SEQUENCE',
        },
      ],
      createdAtIso: now,
      updatedAtIso: now,
    };

    const fullstackEngineeringHarness: WorkflowBlueprint = {
      blueprintId: 'fullstack_engineering_harness',
      name: '全栈研发交付流（插件化 Coding Harness 实写代码）',
      description:
        '仅研发小队启用：架构契约设计 → 挂载 Coding Harness 插件的工程师多轮真实写前后端源码与单测 → QA 实跑测试闭环',
      version: 1,
      status: 'READY',
      isBuiltinTemplate: true,
      guardrails: {
        ...guardrails,
        tokenBudgetLimit: resolveDefaultTokenBudgetLimit(DEFAULT_LONG_HORIZON_TOKEN_BUDGET),
      },
      nodes: [
        {
          nodeId: 'NODE_ARCH_SPEC',
          slotName: '全栈架构与数据契约',
          responsibilityPrompt:
            '设计完整的模块目录结构、HTTP REST API 接口契约（含错误码 401/403/409/422）、状态机与并发控制规则、数据库 DDL 与前端交互页面契约。',
          boundAgentId: resolveAgent('agent_tech_lead', 'agent_general_strategist'),
          requiredCapabilities: ['architecture', 'api_design'],
          gatePolicy: {
            mode: 'RISK_BASED',
            lowRiskAction: 'AUTO_PASS_WITH_AUDIT',
            highRiskAction: 'BLOCK_FOR_HUMAN',
            ownerRole: 'TECH_LEAD',
          },
          layout: { x: 20, y: 40 },
        },
        {
          nodeId: 'NODE_FULLSTACK_CODE',
          slotName: '全栈编码与沙箱自测',
          responsibilityPrompt:
            '通过 Coding Harness 插件在任务隔离目录用 write_file 真实编写可运行的零依赖 Node.js 后端服务/业务逻辑、前端页面（public/index.html + public/app.js + public/styles.css）与完整 node:test 自动化测试套件，并调用 run_all_sandbox_tests 确保全部通过。',
          boundAgentId: resolveAgent('agent_engineer', 'agent_general_creator'),
          requiredCapabilities: ['coding', 'sandbox_dev', 'unit_testing'],
          gatePolicy: {
            mode: 'RISK_BASED',
            lowRiskAction: 'AUTO_PASS_WITH_AUDIT',
            highRiskAction: 'BLOCK_FOR_HUMAN',
            ownerRole: 'SOFTWARE_ENGINEER',
          },
          layout: { x: 52, y: 28 },
        },
        {
          nodeId: 'NODE_CODE_QA',
          slotName: '全栈质量与验收把关',
          responsibilityPrompt:
            '核验沙箱代码与测试覆盖情况、检查是否完整覆盖所有核心需求与前后端交互验收点、无遗漏或占位实现后形成最终验收结论。',
          boundAgentId: resolveAgent('agent_qa', 'agent_general_reviewer'),
          requiredCapabilities: ['qa_testing', 'regression'],
          gatePolicy: {
            mode: 'FORCE_HUMAN_GATE',
            lowRiskAction: 'BLOCK_FOR_HUMAN',
            highRiskAction: 'BLOCK_FOR_HUMAN',
            ownerRole: 'QUALITY_ASSURANCE',
          },
          layout: { x: 82, y: 56 },
        },
      ],
      edges: [
        {
          edgeId: 'eng_seq_1',
          fromNodeId: 'NODE_ARCH_SPEC',
          toNodeId: 'NODE_FULLSTACK_CODE',
          kind: 'SEQUENCE',
        },
        {
          edgeId: 'eng_seq_2',
          fromNodeId: 'NODE_FULLSTACK_CODE',
          toNodeId: 'NODE_CODE_QA',
          kind: 'SEQUENCE',
        },
        {
          edgeId: 'eng_loop_qa',
          fromNodeId: 'NODE_CODE_QA',
          toNodeId: 'NODE_FULLSTACK_CODE',
          kind: 'LOOP_BACK',
          conditionExpr: 'artifact.passed === false',
          maxLoops: 1,
        },
      ],
      createdAtIso: now,
      updatedAtIso: now,
    };

    const softwareDevSquad: WorkflowBlueprint = {
      blueprintId: 'software_dev_squad_v1',
      name: '标准软件开发小组 (PM → PD → Engineer → QA)',
      description:
        '推荐软件开发编排：PM 需求拆解 → PD 交互原型（自动推荐交互原型 Harness）→ Engineer 编码自测（Coding Harness）→ QA 独立验收（含在线编辑器、HTML 实时预览与 ZIP 打包）。',
      version: 1,
      status: 'READY',
      isBuiltinTemplate: true,
      guardrails: {
        ...guardrails,
        tokenBudgetLimit: resolveDefaultTokenBudgetLimit(DEFAULT_LONG_HORIZON_TOKEN_BUDGET),
      },
      nodes: [
        {
          nodeId: 'NODE_DEV_PM',
          slotName: '产品需求与验收 (PM)',
          responsibilityPrompt:
            '拆解业务目标为结构化 PRD：明确用户角色、核心功能边界、主/异常流程、关键接口字段契约与可量化验收标准。',
          boundAgentId: resolveAgent('agent_pm', 'agent_general_researcher'),
          requiredCapabilities: ['prd', 'acceptance_criteria'],
          gatePolicy: {
            mode: 'RISK_BASED',
            lowRiskAction: 'AUTO_PASS_WITH_AUDIT',
            highRiskAction: 'BLOCK_FOR_HUMAN',
            ownerRole: 'PRODUCT_MANAGER',
          },
          layout: { x: 14, y: 42 },
        },
        {
          nodeId: 'NODE_DEV_PD',
          slotName: '交互设计原型 (PD)',
          responsibilityPrompt:
            '依据 PRD 输出页面结构、交互状态流转与表单/错误提示规范；如已挂载交互原型插件，可直接落盘可预览 HTML 原型（prototype/index.html）。',
          boundAgentId: resolveAgent('agent_pd', 'agent_general_strategist'),
          requiredCapabilities: ['ux_design', 'prototype'],
          gatePolicy: {
            mode: 'RISK_BASED',
            lowRiskAction: 'AUTO_PASS_WITH_AUDIT',
            highRiskAction: 'BLOCK_FOR_HUMAN',
            ownerRole: 'PRODUCT_DESIGNER',
          },
          layout: { x: 38, y: 26 },
        },
        {
          nodeId: 'NODE_DEV_ENGINEER',
          slotName: '全栈工程实现 (Engineer)',
          responsibilityPrompt:
            '通过 Coding Harness 插件在任务隔离目录使用 write_file 实现完整后端逻辑、静态前端界面与 node:test 自动化测试套件，并调用 run_all_sandbox_tests 确保 100% 通过。',
          boundAgentId: resolveAgent('agent_engineer', 'agent_general_creator'),
          requiredCapabilities: ['coding', 'sandbox_dev', 'unit_testing'],
          gatePolicy: {
            mode: 'RISK_BASED',
            lowRiskAction: 'AUTO_PASS_WITH_AUDIT',
            highRiskAction: 'BLOCK_FOR_HUMAN',
            ownerRole: 'SOFTWARE_ENGINEER',
          },
          layout: { x: 64, y: 42 },
        },
        {
          nodeId: 'NODE_DEV_QA',
          slotName: '质量测试与验收 (QA)',
          responsibilityPrompt:
            '对照 PRD 验收标准与沙箱测试执行报告核验前后端交付完整度，仅在发现明确缺陷或核心场景未通过时设置 passed: false 并附定位清单。',
          boundAgentId: resolveAgent('agent_qa', 'agent_general_reviewer'),
          requiredCapabilities: ['qa_testing', 'regression'],
          gatePolicy: {
            mode: 'FORCE_HUMAN_GATE',
            lowRiskAction: 'BLOCK_FOR_HUMAN',
            highRiskAction: 'BLOCK_FOR_HUMAN',
            ownerRole: 'QUALITY_ASSURANCE',
          },
          layout: { x: 88, y: 58 },
        },
      ],
      edges: [
        {
          edgeId: 'dev_seq_pm_pd',
          fromNodeId: 'NODE_DEV_PM',
          toNodeId: 'NODE_DEV_PD',
          kind: 'SEQUENCE',
        },
        {
          edgeId: 'dev_seq_pd_eng',
          fromNodeId: 'NODE_DEV_PD',
          toNodeId: 'NODE_DEV_ENGINEER',
          kind: 'SEQUENCE',
        },
        {
          edgeId: 'dev_seq_eng_qa',
          fromNodeId: 'NODE_DEV_ENGINEER',
          toNodeId: 'NODE_DEV_QA',
          kind: 'SEQUENCE',
        },
        {
          edgeId: 'dev_loop_qa_eng',
          fromNodeId: 'NODE_DEV_QA',
          toNodeId: 'NODE_DEV_ENGINEER',
          kind: 'LOOP_BACK',
          conditionExpr: 'artifact.passed === false',
          maxLoops: 1,
        },
      ],
      createdAtIso: now,
      updatedAtIso: now,
    };

    for (const bp of [
      generalDelivery,
      researchDecision,
      fullstackEngineeringHarness,
      softwareDevSquad,
    ]) {
      if (!this.blueprints.has(bp.blueprintId)) {
        this.blueprints.set(bp.blueprintId, bp);
      }
    }
  }
}
