/**
 * @file SkillRegistry.ts
 * @description 渐进式披露 Skill（技能包）注册与加载中心（Phase 2）。
 *
 * 设计理念：
 * 1. 支持两种加载模式：
 *    - `ALWAYS`：关键铁律型 Skill，直接注入 Agent 的 System Prompt；
 *    - `ON_DEMAND`：专项操作型 Skill，常驻 System Prompt 中仅暴露轻量目录（skillId + name + summary + triggerHints），
 *      由 Agent 运行期通过内置元工具 `load_skill(skillId)` 按需拉取完整 SOP 与自查清单，防止上下文爆炸。
 * 2. 支持从 `configs/skills/<skillId>/SKILL.md` 自动发现与加载，也支持运行时 CRUD 与持久化同步。
 */

import * as fs from 'node:fs';
import * as path from 'node:path';
import { parse as parseYaml } from 'yaml';

import type { SkillDefinition, SkillLoadMode } from '../../domain/agentProfile.ts';

export interface ProgressiveSkillBundle {
  /** 常驻注入 System Prompt 的 ALWAYS 技能完整正文 */
  readonly alwaysOnInstructions: ReadonlyArray<{
    readonly skillId: string;
    readonly name: string;
    readonly instructionMarkdown: string;
  }>;
  /** 常驻 System Prompt 的轻量按需目录（供 Agent 自主决定是否 load_skill） */
  readonly onDemandCatalog: ReadonlyArray<{
    readonly skillId: string;
    readonly name: string;
    readonly summary: string;
    readonly triggerHints: ReadonlyArray<string>;
  }>;
  /** 汇总所有已激活技能的验收自查清单（供独立盲审 Self-Critique 使用） */
  readonly acceptanceChecklist: ReadonlyArray<string>;
}

const BUILTIN_PRESET_SKILLS: ReadonlyArray<Omit<SkillDefinition, 'updatedAtIso'>> = [
  {
    skillId: 'skill_structured_prd',
    name: '结构化需求拆解与埋点前置',
    summary: '将模糊业务目标拆解为可量化验收标准（AC）与前置埋点事件。',
    loadMode: 'ON_DEMAND',
    triggerHints: ['需求', 'PRD', '用户故事', '埋点', '立项'],
    instructionMarkdown: [
      '### 操作 SOP',
      '1. 逐条对照原始核心需求 ID，严禁合并或遗漏任何条目；',
      '2. 每条需求至少产出一个具备可量化指标（延迟/成功率/权限边界）的验收标准；',
      '3. 同步规划业务转化或审计关键埋点，确保下游数据分析师有据可查。',
      '### 避坑反例',
      '- 严禁使用“后续补充”“待定”“TBD”等延迟兑现措辞。',
    ].join('\n'),
    acceptanceChecklist: [
      '所有核心需求 ID 均已覆盖且无删减',
      '验收标准可量化验证，无模糊表述',
      '无 TBD/TODO/待定 等占位词',
    ],
    version: '1.0.0',
  },
  {
    skillId: 'skill_security_and_compliance',
    name: '企业安全与合规红线审查',
    summary: '识别权限越权、敏感数据泄露、不可逆数据变更与合规风险条款。',
    loadMode: 'ON_DEMAND',
    triggerHints: ['安全', '权限', 'RBAC', '支付', '合规', 'DDL', '合同', '风险'],
    instructionMarkdown: [
      '### 操作 SOP',
      '1. 检查是否存在未鉴权写操作、敏感凭证硬编码或高危数据表结构变更；',
      '2. 对识别出的每项高风险项给出具体 `riskFlags` 标签与缓解方案；',
      '3. 若发现不可自动化解的红线冲突，明确标记 `declaredRiskLevel: "HIGH"` 或 `"CRITICAL"`。',
    ].join('\n'),
    acceptanceChecklist: ['显式评估了权限、数据脱敏与不可逆变更风险', '高风险场景未低报为 LOW'],
    version: '1.0.0',
  },
  {
    skillId: 'skill_evidence_grounded_review',
    name: '证据驱动的交叉核验与自审',
    summary: '先查知识库与工具证据再给结论，严禁凭空编造事实或指标。',
    loadMode: 'ALWAYS',
    triggerHints: ['核验', '评审', '复盘', '审计', '审查'],
    instructionMarkdown: [
      '### 核心纪律',
      '1. 凡涉及已有制度、历史规范、代码路径或外部数据，优先调用知识库或 MCP 工具核实；',
      '2. 在 `agentRationale` 中说明关键判断依据与权衡；',
      '3. 交付物必须严格符合约定的 JSON Schema，字段完整无省略号。',
    ].join('\n'),
    acceptanceChecklist: [
      '关键结论具备输入上下文、知识库或工具返回依据',
      '输出 JSON 字段完整且无占位省略',
    ],
    version: '1.0.0',
  },
  {
    skillId: 'skill_coding_harness',
    name: '全栈工程 Coding Harness 实战规约',
    summary: '面向对象分层实现、原生零依赖 HTTP API 与可交互前端落盘及全量 node:test 闭环验证。',
    loadMode: 'ON_DEMAND',
    triggerHints: ['源码', '接口', '状态机', '并发', '前端', '单测', 'coding', 'write_file'],
    instructionMarkdown: [
      '### 工程交付 SOP（仅研发插件挂载时激活）',
      '1. 按关注点分离写出真实可运行的源码文件，严禁写只有空壳方法的占位文件；',
      '2. 若需求包含后端服务与前端看板，必须同时写出零外部依赖 Node.js HTTP 服务与 `public/index.html` + `public/app.js` + `public/styles.css`；',
      '3. 编写 `tests/*.spec.mjs` 真实测试业务核心分支、并发冲突、鉴权拦截与边界异常；',
      '4. 调用 `mcp__mcp_local_sandbox__run_all_sandbox_tests` 确保 100% 通过后再交卷。',
    ].join('\n'),
    acceptanceChecklist: [
      '已通过 write_file 写入核心业务与前端/接口源码（非空壳模板）',
      '已编写覆盖关键路径与异常分支的自动化测试',
      'run_all_sandbox_tests 已真实运行并返回 passed: true',
    ],
    version: '1.0.0',
  },
  {
    skillId: 'skill_ui_prototype_harness',
    name: '产品交互原型与前端规约 Harness',
    summary:
      '输出结构完整的 HTML/CSS/JS 可预览交互原型与前端页面线框说明，并落盘到隔离工作区供直接预览。',
    loadMode: 'ON_DEMAND',
    triggerHints: ['原型', 'prototype', '界面', '交互', '线框', '设计', 'html', 'ui'],
    instructionMarkdown: [
      '### 产品交互原型交付 SOP（仅设计/原型插件挂载时激活）',
      '1. 当需要向业务或工程师呈现直观页面结构时，调用 `mcp__mcp_local_sandbox__write_file` 输出自包含或静态资源清晰的原型文件（推荐 `prototype/index.html` 或 `public/prototype.html`）；',
      '2. 原型 HTML 应包含真实的视图布局、状态标签、关键表单与交互流程说明，方便在工作区「预览原型」面板直接渲染查看；',
      '3. 若需求仅为纯文案/流程图规约，可按结构化字段输出线框与验收路径，严禁强行编造后端测试结果。',
    ].join('\n'),
    acceptanceChecklist: [
      '关键页面结构、状态切换与用户操作路径清晰可验证',
      '若已落盘 HTML 原型文件，确保路径归于工作区目录内且结构完整',
    ],
    version: '1.0.0',
  },
];

export class SkillRegistry {
  private readonly skills = new Map<string, SkillDefinition>();

  public constructor(options?: { seedBuiltins?: boolean; skillsDir?: string }) {
    if (options?.seedBuiltins !== false) {
      const now = new Date().toISOString();
      for (const preset of BUILTIN_PRESET_SKILLS) {
        this.skills.set(preset.skillId, { ...preset, updatedAtIso: now });
      }
    }
    if (options?.skillsDir) {
      this.loadFromDirectory(options.skillsDir);
    }
  }

  public upsertSkill(
    input: Omit<SkillDefinition, 'updatedAtIso' | 'version'> & {
      version?: string;
      updatedAtIso?: string;
    },
  ): SkillDefinition {
    const skillId = String(input.skillId ?? '').trim();
    if (!skillId) {
      throw new Error('skillId 不能为空');
    }
    const name = String(input.name ?? '').trim();
    if (!name) {
      throw new Error(`Skill [${skillId}] 缺少名称`);
    }
    const loadMode: SkillLoadMode = input.loadMode === 'ALWAYS' ? 'ALWAYS' : 'ON_DEMAND';
    const record: SkillDefinition = {
      skillId,
      name,
      summary: String(input.summary ?? name).trim(),
      loadMode,
      triggerHints: [...(input.triggerHints ?? [])].map((h) => String(h).trim()).filter(Boolean),
      instructionMarkdown: String(input.instructionMarkdown ?? '').trim(),
      acceptanceChecklist: [...(input.acceptanceChecklist ?? [])]
        .map((c) => String(c).trim())
        .filter(Boolean),
      ...(input.requiredMcpTools?.length ? { requiredMcpTools: [...input.requiredMcpTools] } : {}),
      version: input.version?.trim() || '1.0.0',
      updatedAtIso: input.updatedAtIso ?? new Date().toISOString(),
    };
    this.skills.set(skillId, record);
    return record;
  }

  public getSkill(skillId: string): SkillDefinition | undefined {
    return this.skills.get(skillId);
  }

  public listSkills(): ReadonlyArray<SkillDefinition> {
    return [...this.skills.values()];
  }

  public deleteSkill(skillId: string): boolean {
    return this.skills.delete(skillId);
  }

  /**
   * 渐进式披露打包：将 ALWAYS 技能全文与 ON_DEMAND 轻量目录分离返回。
   */
  public buildProgressiveBundle(skillIds: ReadonlyArray<string>): ProgressiveSkillBundle {
    const alwaysOnInstructions: Array<{
      skillId: string;
      name: string;
      instructionMarkdown: string;
    }> = [];
    const onDemandCatalog: Array<{
      skillId: string;
      name: string;
      summary: string;
      triggerHints: ReadonlyArray<string>;
    }> = [];
    const checklistSet = new Set<string>();

    for (const id of skillIds) {
      const skill = this.skills.get(id);
      if (!skill) {
        continue;
      }
      if (skill.loadMode === 'ALWAYS') {
        alwaysOnInstructions.push({
          skillId: skill.skillId,
          name: skill.name,
          instructionMarkdown: skill.instructionMarkdown,
        });
        for (const item of skill.acceptanceChecklist) {
          checklistSet.add(item);
        }
      } else {
        onDemandCatalog.push({
          skillId: skill.skillId,
          name: skill.name,
          summary: skill.summary,
          triggerHints: [...skill.triggerHints],
        });
      }
    }

    return {
      alwaysOnInstructions,
      onDemandCatalog,
      acceptanceChecklist: [...checklistSet],
    };
  }

  /**
   * 从磁盘目录（`<dir>/<skillId>/SKILL.md`）扫描并加载 Markdown + YAML Frontmatter 技能文件。
   */
  public loadFromDirectory(dirPath: string): number {
    if (!fs.existsSync(dirPath)) {
      return 0;
    }
    let loaded = 0;
    for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
      if (!entry.isDirectory()) {
        continue;
      }
      const skillFile = path.join(dirPath, entry.name, 'SKILL.md');
      if (!fs.existsSync(skillFile)) {
        continue;
      }
      const raw = fs.readFileSync(skillFile, 'utf-8');
      const parsed = this.parseSkillMarkdown(entry.name, raw);
      this.upsertSkill(parsed);
      loaded += 1;
    }
    return loaded;
  }

  public parseSkillMarkdown(
    fallbackId: string,
    rawContent: string,
  ): Omit<SkillDefinition, 'updatedAtIso'> {
    const match = rawContent.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
    if (!match) {
      return {
        skillId: fallbackId,
        name: fallbackId,
        summary: fallbackId,
        loadMode: 'ON_DEMAND',
        triggerHints: [],
        instructionMarkdown: rawContent.trim(),
        acceptanceChecklist: [],
        version: '1.0.0',
      };
    }
    const frontmatter = (parseYaml(match[1]) as Record<string, unknown> | null) ?? {};
    const body = match[2].trim();
    return {
      skillId: String(frontmatter.skillId ?? frontmatter.id ?? fallbackId).trim(),
      name: String(frontmatter.name ?? fallbackId).trim(),
      summary: String(frontmatter.summary ?? frontmatter.description ?? fallbackId).trim(),
      loadMode: frontmatter.loadMode === 'ALWAYS' ? 'ALWAYS' : 'ON_DEMAND',
      triggerHints: Array.isArray(frontmatter.triggerHints)
        ? frontmatter.triggerHints.map(String)
        : [],
      instructionMarkdown: body,
      acceptanceChecklist: Array.isArray(frontmatter.acceptanceChecklist)
        ? frontmatter.acceptanceChecklist.map(String)
        : [],
      requiredMcpTools: Array.isArray(frontmatter.requiredMcpTools)
        ? frontmatter.requiredMcpTools.map(String)
        : undefined,
      version: String(frontmatter.version ?? '1.0.0'),
    };
  }

  public exportSnapshot(): ReadonlyArray<SkillDefinition> {
    return [...this.skills.values()];
  }

  public restoreSnapshot(skills?: ReadonlyArray<SkillDefinition> | null): void {
    if (!skills || skills.length === 0) {
      return;
    }
    for (const s of skills) {
      this.skills.set(s.skillId, s);
    }
  }
}
