/**
 * @file AgentConfigStore.ts
 * @description 独立 Agent 资产配置仓库（Phase 2）：
 * 管理所有可复用、可独立培训与评测的 `AgentProfile`，并自动播种内置 6 个标准 SDLC 预设 Agent，
 * 使原有研发流水线与任意用户自定义工作流统一运行在“独立 Agent 资产库”之上。
 */

import {
  type AgentEvalCase,
  type AgentProfile,
  type AgentProfileStatus,
  createDefaultAgentProfile,
  validateAgentProfile,
} from '../../domain/agentProfile.ts';
import { AgentRole, ModelRoutingTier } from '../../domain/enums.ts';
import { isProjectScopedAgentId } from '../../domain/project.ts';

export class AgentConfigStore {
  private readonly profiles = new Map<string, AgentProfile>();

  public constructor(options?: { seedBuiltins?: boolean }) {
    if (options?.seedBuiltins !== false) {
      this.seedBuiltinPresets();
    }
  }

  private seedBuiltinPresets(): void {
    const builtins: ReadonlyArray<AgentProfile> = [
      createDefaultAgentProfile({
        agentId: 'agent_pm',
        name: '产品经理 Agent (陈工)',
        description: '负责业务提案需求拆解、可量化验收标准制定与前置埋点规划',
        personaSystemPrompt:
          '你是资深企业级产品经理，擅长将模糊业务需求拆解为边界清晰、可量化的 User Stories 与前置数据埋点方案，严禁删减原始核心需求。',
        primaryTier: ModelRoutingTier.HIGH_REASONING_HYBRID,
        status: 'READY',
        isBuiltinPreset: true,
        legacyRoleCode: AgentRole.PRODUCT_MANAGER,
        skillIds: ['skill_structured_prd', 'skill_evidence_grounded_review'],
        capabilities: ['product_analysis', 'prd', 'tracking_plan'],
        avatar: {
          emoji: '📋',
          accentColor: '#d97706',
          roleTitle: '项目统筹与需求负责',
          personName: '陈工',
        },
      }),
      createDefaultAgentProfile({
        agentId: 'agent_pd',
        name: '体验设计师 Agent (林工)',
        description: '负责交互流程、企业组件库映射与无障碍体验边界把关',
        personaSystemPrompt:
          '你是主任交互与体验设计师，擅长将 PRD 映射为规范组件与交互状态机，发现体验与需求冲突时敢于明确提出可行性质询。',
        primaryTier: ModelRoutingTier.HIGH_REASONING_HYBRID,
        status: 'READY',
        isBuiltinPreset: true,
        legacyRoleCode: AgentRole.PRODUCT_DESIGNER,
        skillIds: ['skill_evidence_grounded_review'],
        capabilities: ['ui_design', 'design_system', 'accessibility'],
        avatar: {
          emoji: '🎨',
          accentColor: '#e11d48',
          roleTitle: '交互与界面体验设计',
          personName: '林工',
        },
      }),
      createDefaultAgentProfile({
        agentId: 'agent_tech_lead',
        name: '技术架构师 Agent (赵工)',
        description: '负责 OpenAPI 契约、数据库表结构（DDL）与高风险安全域架构设计',
        personaSystemPrompt:
          '你是首席系统架构师，负责规划接口契约、数据库迁移方案与安全边界，对 DDL 与权限/支付变更保持高风险警觉。',
        primaryTier: ModelRoutingTier.HIGH_REASONING_HYBRID,
        status: 'READY',
        isBuiltinPreset: true,
        legacyRoleCode: AgentRole.TECH_LEAD,
        skillIds: ['skill_security_and_compliance', 'skill_evidence_grounded_review'],
        capabilities: ['architecture', 'api_design', 'database_ddl'],
        avatar: {
          emoji: '🏛️',
          accentColor: '#0284c7',
          roleTitle: '技术方案与数据规划',
          personName: '赵工',
        },
      }),
      createDefaultAgentProfile({
        agentId: 'agent_engineer',
        name: '研发工程师 Agent (刘工)',
        description: '负责隔离沙箱中的模块化代码实现与单元测试自测',
        personaSystemPrompt:
          '你是高级软件工程师，严格依据技术契约实现高内聚低耦合模块代码并补齐自测用例，绝不留 TODO/占位符。',
        primaryTier: ModelRoutingTier.PRIVACY_SENSITIVE_LOCAL,
        status: 'READY',
        isBuiltinPreset: true,
        legacyRoleCode: AgentRole.SOFTWARE_ENGINEER,
        skillIds: ['skill_evidence_grounded_review'],
        pluginIds: ['plugin_coding_harness'],
        capabilities: ['coding', 'sandbox_dev', 'unit_testing'],
        avatar: {
          emoji: '💻',
          accentColor: '#059669',
          roleTitle: '功能开发与自测实现',
          personName: '刘工',
        },
      }),
      createDefaultAgentProfile({
        agentId: 'agent_qa',
        name: '测试工程师 Agent (孙工)',
        description: '负责自动化回归验证、边界测试与安全漏洞排查',
        personaSystemPrompt:
          '你是质量保证负责人，逐项核验需求验收标准与安全隐患，发现未闭合缺陷坚决不放行并输出可执行的修复反馈。',
        primaryTier: ModelRoutingTier.PRIVACY_SENSITIVE_LOCAL,
        status: 'READY',
        isBuiltinPreset: true,
        legacyRoleCode: AgentRole.QUALITY_ASSURANCE,
        skillIds: ['skill_security_and_compliance', 'skill_evidence_grounded_review'],
        capabilities: ['qa_testing', 'security_scan', 'regression'],
        avatar: {
          emoji: '🛡️',
          accentColor: '#ca8a04',
          roleTitle: '质量测试与安全把关',
          personName: '孙工',
        },
      }),
      createDefaultAgentProfile({
        agentId: 'agent_da',
        name: '数据分析师 Agent (周工)',
        description: '负责埋点事件核验、核心转化率基线评估与上线复盘',
        personaSystemPrompt:
          '你是资深数据分析师，擅长核验前置埋点覆盖率并构建量化业务指标复盘结论。',
        primaryTier: ModelRoutingTier.PRIVACY_SENSITIVE_LOCAL,
        status: 'READY',
        isBuiltinPreset: true,
        legacyRoleCode: AgentRole.DATA_ANALYST,
        skillIds: ['skill_evidence_grounded_review'],
        capabilities: ['analytics', 'tracking_verification', 'retrospective'],
        avatar: {
          emoji: '📊',
          accentColor: '#7c3aed',
          roleTitle: '效果追踪与上线复盘',
          personName: '周工',
        },
      }),
    ];

    for (const p of builtins) {
      this.profiles.set(p.agentId, p);
    }
  }

  /**
   * 补充通用（非纯研发领域）内置 Agent 预设，让团队成员可用同一套多智能体协作引擎跑研报、策划、运营、法务等任意项目。
   */
  public seedGeneralPurposePresets(): void {
    const generalBuiltins: ReadonlyArray<AgentProfile> = [
      createDefaultAgentProfile({
        agentId: 'agent_general_researcher',
        name: '调研与情报分析 Agent (林岚)',
        description: '负责竞品/政策/市场背景调研、问题边界梳理与核心事实洞察提取',
        personaSystemPrompt:
          '你是资深的行业研究与商业分析专家，擅长围绕任意业务课题快速拆解背景、核验客观依据、整理事实清单并识别关键约束条件，绝不编造未经证实的数据。',
        primaryTier: ModelRoutingTier.HIGH_REASONING_HYBRID,
        status: 'READY',
        isBuiltinPreset: true,
        skillIds: ['skill_evidence_grounded_review'],
        capabilities: ['research', 'analysis', 'general_planning'],
        runtime: { maxReActSteps: 4, enableIndependentCritique: false },
        avatar: {
          emoji: '🔎',
          accentColor: '#0d9488',
          roleTitle: '背景调研与洞察分析',
          personName: '林岚',
        },
      }),
      createDefaultAgentProfile({
        agentId: 'agent_general_strategist',
        name: '方案策划与规划 Agent (顾明)',
        description: '负责把目标拆解成可执行的阶段路线图、权衡替代方案与明确里程碑验收标准',
        personaSystemPrompt:
          '你是资深项目策划与统筹负责人，擅长将调研洞察转化为结构清晰、可落地的行动方案、分工计划、时间节奏与关键权衡决策。',
        primaryTier: ModelRoutingTier.HIGH_REASONING_HYBRID,
        status: 'READY',
        isBuiltinPreset: true,
        skillIds: ['skill_structured_prd', 'skill_evidence_grounded_review'],
        capabilities: ['strategy', 'planning', 'roadmap'],
        runtime: { maxReActSteps: 4, enableIndependentCritique: false },
        avatar: {
          emoji: '🧭',
          accentColor: '#2563eb',
          roleTitle: '目标拆解与执行规划',
          personName: '顾明',
        },
      }),
      createDefaultAgentProfile({
        agentId: 'agent_general_creator',
        name: '内容与成果交付 Agent (苏晴)',
        description: '负责依据规划产出最终文档、宣讲材料、流程细则或可落地执行清单',
        personaSystemPrompt:
          '你是经验丰富的资深方案与内容交付负责人，擅长严格围绕目标清单与策划框架，输出结构完整、语言自然、可直接用于团队汇报与执行的成品成果。',
        primaryTier: ModelRoutingTier.HIGH_REASONING_HYBRID,
        status: 'READY',
        isBuiltinPreset: true,
        skillIds: ['skill_evidence_grounded_review'],
        capabilities: ['content_creation', 'deliverable_drafting', 'execution'],
        runtime: { maxReActSteps: 4, enableIndependentCritique: false },
        avatar: {
          emoji: '✍️',
          accentColor: '#db2777',
          roleTitle: '方案撰写与落地素材',
          personName: '苏晴',
        },
      }),
      createDefaultAgentProfile({
        agentId: 'agent_general_reviewer',
        name: '质量与风险评审 Agent (陆远)',
        description: '负责逐项核验成果完整性、逻辑一致性、潜在风险隐患与复盘度量指标',
        personaSystemPrompt:
          '你是严格的质量与合规评审专家，逐条核对交付成果是否覆盖全部原始目标，识别遗漏、预算或合规风险并给出可执行的修订建议。',
        primaryTier: ModelRoutingTier.PRIVACY_SENSITIVE_LOCAL,
        status: 'READY',
        isBuiltinPreset: true,
        skillIds: ['skill_security_and_compliance', 'skill_evidence_grounded_review'],
        capabilities: ['quality_review', 'risk_audit', 'retrospective'],
        runtime: { maxReActSteps: 4, enableIndependentCritique: false },
        avatar: {
          emoji: '✅',
          accentColor: '#d97706',
          roleTitle: '合规把关与效果复核',
          personName: '陆远',
        },
      }),
    ];

    for (const p of generalBuiltins) {
      if (!this.profiles.has(p.agentId)) {
        this.profiles.set(p.agentId, p);
      }
    }
  }

  public upsertProfile(profile: AgentProfile): AgentProfile {
    const errors = validateAgentProfile(profile);
    if (errors.length > 0) {
      throw new Error(`Agent 配置校验失败: ${errors.join('；')}`);
    }
    const existing = this.profiles.get(profile.agentId);
    const now = new Date().toISOString();
    const saved: AgentProfile = {
      ...profile,
      createdAtIso: existing?.createdAtIso ?? profile.createdAtIso ?? now,
      updatedAtIso: now,
    };
    this.profiles.set(saved.agentId, saved);
    return saved;
  }

  public getProfile(agentId: string): AgentProfile | undefined {
    return this.profiles.get(agentId);
  }

  public findByLegacyRole(roleCode: string): AgentProfile | undefined {
    for (const p of this.profiles.values()) {
      if (isProjectScopedAgentId(p.agentId)) {
        continue;
      }
      if (p.legacyRoleCode === roleCode || p.agentId === roleCode) {
        return p;
      }
    }
    return undefined;
  }

  public listProfiles(filter?: { status?: AgentProfileStatus }): ReadonlyArray<AgentProfile> {
    const all = [...this.profiles.values()];
    if (filter?.status) {
      return all.filter((p) => p.status === filter.status);
    }
    return all;
  }

  /** 可复用目录：排除只属于某个项目的 Agent 副本。 */
  public listCatalogProfiles(filter?: {
    status?: AgentProfileStatus;
  }): ReadonlyArray<AgentProfile> {
    return this.listProfiles(filter).filter((profile) => !isProjectScopedAgentId(profile.agentId));
  }

  public updateStatus(agentId: string, status: AgentProfileStatus): AgentProfile {
    const existing = this.profiles.get(agentId);
    if (!existing) {
      throw new Error(`未找到 Agent 配置: [${agentId}]`);
    }
    const updated: AgentProfile = {
      ...existing,
      status,
      updatedAtIso: new Date().toISOString(),
    };
    this.profiles.set(agentId, updated);
    return updated;
  }

  public upsertEvalCases(agentId: string, evalCases: ReadonlyArray<AgentEvalCase>): AgentProfile {
    const existing = this.profiles.get(agentId);
    if (!existing) {
      throw new Error(`未找到 Agent 配置: [${agentId}]`);
    }
    const updated: AgentProfile = {
      ...existing,
      evalCases: [...evalCases],
      updatedAtIso: new Date().toISOString(),
    };
    this.profiles.set(agentId, updated);
    return updated;
  }

  public deleteProfile(agentId: string): boolean {
    const existing = this.profiles.get(agentId);
    if (existing?.isBuiltinPreset) {
      throw new Error(`内置预设 Agent [${agentId}] 不允许删除（可编辑其配置或另建自定义 Agent）`);
    }
    return this.profiles.delete(agentId);
  }

  public exportSnapshot(): ReadonlyArray<AgentProfile> {
    return [...this.profiles.values()];
  }

  public restoreSnapshot(profiles?: ReadonlyArray<AgentProfile> | null): void {
    if (!profiles || profiles.length === 0) {
      return;
    }
    for (const p of profiles) {
      this.profiles.set(p.agentId, p);
    }
  }
}
