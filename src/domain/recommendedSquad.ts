/**
 * @file recommendedSquad.ts
 * @description 系统内置推荐协同小组编排清单（Curated Recommended Squads）。
 *
 * 将常见的多智能体协作模式与对应角色的 Harness 插件、工作台编辑器能力绑定，
 * 用户可一键套用小组蓝图并自动为对应岗位挂载插件，同时保持非工程小组零编码插件污染。
 */

import type { RecommendedWorkbenchCapabilityId } from './agentPlugin.ts';

export type RecommendedSquadCategory = 'engineering' | 'general' | 'research';

export interface RecommendedSquadRoleSpec {
  readonly slotId: string;
  readonly slotName: string;
  readonly agentId: string;
  readonly roleTitle: string;
  readonly recommendedPlugins: ReadonlyArray<string>;
  readonly recommendedTools: ReadonlyArray<RecommendedWorkbenchCapabilityId>;
  readonly rationale: string;
}

export interface RecommendedSquadPreset {
  readonly squadId: string;
  readonly name: string;
  readonly category: RecommendedSquadCategory;
  readonly tagline: string;
  readonly description: string;
  readonly blueprintId: string;
  readonly recommendedEditorPlugins: ReadonlyArray<string>;
  readonly recommendedHarnessPlugins: ReadonlyArray<string>;
  readonly recommendedWorkbenchCapabilities: ReadonlyArray<RecommendedWorkbenchCapabilityId>;
  readonly roles: ReadonlyArray<RecommendedSquadRoleSpec>;
}

export const WORKBENCH_CAPABILITY_LABELS: Readonly<
  Record<RecommendedWorkbenchCapabilityId, string>
> = {
  code_editor: '在线代码编辑器',
  html_preview: '交互原型实时预览',
  doc_editor: '交付文档编辑',
  zip_export: '一键 ZIP 打包下载',
  sandbox_test_runner: '沙箱自动测试',
};

export const BUILTIN_RECOMMENDED_SQUADS: ReadonlyArray<RecommendedSquadPreset> = [
  {
    squadId: 'squad_software_dev',
    name: '标准软件开发小组 (PM → PD → Engineer → QA)',
    category: 'engineering',
    tagline: '一键激活全栈 Coding + 交互原型 Harness、在线编辑器与 ZIP 交付',
    description:
      '专为 Web 应用、工具系统与全栈功能研发设计：PM 定义业务契约与验收标准，PD 产出可预览交互原型（挂载 `plugin_design_prototype`），Engineer 挂载 `plugin_coding_harness` 完成编码与闭环测试，QA 终审质量并交付源码。',
    blueprintId: 'software_dev_squad_v1',
    recommendedEditorPlugins: ['plugin_design_prototype', 'plugin_coding_harness'],
    recommendedHarnessPlugins: ['plugin_design_prototype', 'plugin_coding_harness'],
    recommendedWorkbenchCapabilities: [
      'code_editor',
      'html_preview',
      'zip_export',
      'sandbox_test_runner',
    ],
    roles: [
      {
        slotId: 'NODE_DEV_PM',
        slotName: '产品需求与验收 (PM)',
        agentId: 'agent_pm',
        roleTitle: '产品经理 (PM)',
        recommendedPlugins: [],
        recommendedTools: ['doc_editor'],
        rationale: '拆解真实需求、明确交互流程与验收清单，不挂载编码工具以免混淆职责。',
      },
      {
        slotId: 'NODE_DEV_PD',
        slotName: '交互设计原型 (PD)',
        agentId: 'agent_pd',
        roleTitle: '产品设计师 (PD)',
        recommendedPlugins: ['plugin_design_prototype'],
        recommendedTools: ['code_editor', 'html_preview', 'zip_export'],
        rationale:
          '自动挂载交互原型设计 Harness，可直接在任务隔离目录写出 HTML/CSS 原型并在工作台实时预览。',
      },
      {
        slotId: 'NODE_DEV_ENGINEER',
        slotName: '全栈工程实现 (Engineer)',
        agentId: 'agent_engineer',
        roleTitle: '软件工程师 (Engineer)',
        recommendedPlugins: ['plugin_coding_harness'],
        recommendedTools: ['code_editor', 'html_preview', 'zip_export', 'sandbox_test_runner'],
        rationale:
          '自动挂载 Coding Harness 与测试闸门，产出完整前后端源码并在通过 node:test 后交付编辑与打包。',
      },
      {
        slotId: 'NODE_DEV_QA',
        slotName: '质量测试与验收 (QA)',
        agentId: 'agent_qa',
        roleTitle: '测试与质量工程师 (QA)',
        recommendedPlugins: [],
        recommendedTools: ['code_editor', 'sandbox_test_runner', 'zip_export'],
        rationale: '依据测试执行报告与源码分支变更开展独立质检，异常时触发定向返工。',
      },
    ],
  },
  {
    squadId: 'squad_general_project',
    name: '通用内容策划小组 (Researcher → Strategist → Creator → Reviewer)',
    category: 'general',
    tagline: '零工程污染 · 聚焦调研、策略策划、多文件文档产出与质量复核',
    description:
      '适用于策划方案、行业白皮书、营销脚本与知识整理等非研发类任务；全程保持轻量通用 Agent Harness，不注入任何编程测试或工程约束。',
    blueprintId: 'general_project_delivery',
    recommendedEditorPlugins: ['plugin_workspace_artifacts'],
    recommendedHarnessPlugins: [],
    recommendedWorkbenchCapabilities: ['doc_editor', 'zip_export'],
    roles: [
      {
        slotId: 'NODE_RESEARCH',
        slotName: '背景调研与资料梳理',
        agentId: 'agent_general_researcher',
        roleTitle: '通用调研员',
        recommendedPlugins: [],
        recommendedTools: ['doc_editor'],
        rationale: '完成事实检索、结构化摘要与信息核对。',
      },
      {
        slotId: 'NODE_STRATEGY',
        slotName: '方案规划与策略构思',
        agentId: 'agent_general_strategist',
        roleTitle: '通用策略规划师',
        recommendedPlugins: [],
        recommendedTools: ['doc_editor'],
        rationale: '制定清晰执行方案与节奏里程碑，聚焦逻辑决策而非写代码。',
      },
      {
        slotId: 'NODE_EXECUTION',
        slotName: '核心内容撰写与物料制作',
        agentId: 'agent_general_creator',
        roleTitle: '通用内容创作者',
        recommendedPlugins: ['plugin_workspace_artifacts'],
        recommendedTools: ['doc_editor', 'zip_export'],
        rationale: '按需使用通用工作区插件整理 Markdown / CSV 文档并统一导出，不含代码执行器。',
      },
      {
        slotId: 'NODE_REVIEW',
        slotName: '综合质量与合规复核',
        agentId: 'agent_general_reviewer',
        roleTitle: '通用质检评审员',
        recommendedPlugins: [],
        recommendedTools: ['doc_editor'],
        rationale: '审核逻辑连贯性与事实一致性，确保交付可直接使用。',
      },
    ],
  },
  {
    squadId: 'squad_research_decision',
    name: '深度研究与决策小组 (Intel → Proposal → Risk Review)',
    category: 'research',
    tagline: '多维对比论证 · 风险评估 · 战略建议书生成',
    description:
      '面向技术选型、商业可行性评估、竞品对标与投研报告场景，三阶段串联对比论证与批判性审查。',
    blueprintId: 'research_and_decision',
    recommendedEditorPlugins: [],
    recommendedHarnessPlugins: [],
    recommendedWorkbenchCapabilities: ['doc_editor', 'zip_export'],
    roles: [
      {
        slotId: 'NODE_INTEL',
        slotName: '一手资料收集与核验',
        agentId: 'agent_general_researcher',
        roleTitle: '情报调研员',
        recommendedPlugins: [],
        recommendedTools: ['doc_editor'],
        rationale: '汇集客观证据与可对比指标维度。',
      },
      {
        slotId: 'NODE_PROPOSAL',
        slotName: '结构化论证与方案建议书',
        agentId: 'agent_general_strategist',
        roleTitle: '战略分析师',
        recommendedPlugins: [],
        recommendedTools: ['doc_editor'],
        rationale: '生成成本效益矩阵、优劣对比表与分阶段路线图。',
      },
      {
        slotId: 'NODE_RISK_REVIEW',
        slotName: '独立批评性复审与定稿',
        agentId: 'agent_general_reviewer',
        roleTitle: '独立评审员',
        recommendedPlugins: [],
        recommendedTools: ['doc_editor', 'zip_export'],
        rationale: '识别关键盲区、补充边界假设并形成最终建议书。',
      },
    ],
  },
];

export function getRecommendedSquadById(squadId: string): RecommendedSquadPreset | undefined {
  return BUILTIN_RECOMMENDED_SQUADS.find((s) => s.squadId === squadId);
}
