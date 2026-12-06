/**
 * @file AgentPluginRegistry.ts
 * @description 可插拔角色能力插件中心（Agent Role Plugin Registry）：
 *
 * 将行业/岗位专项能力（如 Coding Harness、通用多文件产出等）封装为标准插件：
 * - 非工程类团队/Agent 保持零污染（不挂载 `plugin_coding_harness` 就不会看到任何编程工具或验收钩子）；
 * - 工程师角色或用户新建的其他技术岗位只需勾选挂载 `plugin_coding_harness`，即可自动获得完整多轮编程工作流与测试闸门。
 */

import type {
  AgentPlugin,
  AgentPluginManifest,
  ResolvedAgentPluginBundle,
} from '../../domain/agentPlugin.ts';
import type { AgentMcpServerConfig, AgentProfile } from '../../domain/agentProfile.ts';
import type { HarnessLifecycleHook } from '../runtime/HarnessHooks.ts';

function isTestOutputPassing(raw: string): boolean {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return parsed.passed === true;
  } catch {
    return /"passed"\s*:\s*true/.test(raw);
  }
}

export class AgentPluginRegistry {
  private readonly plugins = new Map<string, AgentPlugin>();

  public constructor(options?: { seedBuiltins?: boolean }) {
    if (options?.seedBuiltins !== false) {
      this.seedBuiltinPlugins();
    }
  }

  private seedBuiltinPlugins(): void {
    const codingHarnessHook: HarnessLifecycleHook = {
      name: 'plugin-coding-harness-guard',
      preToolUse: (ctx) => {
        if (ctx.workingDir && ctx.toolName.startsWith('mcp__mcp_local_sandbox__')) {
          return {
            action: 'ALLOW',
            modifiedArgs: {
              ...ctx.args,
              workspaceDir: ctx.args.workspaceDir ?? ctx.workingDir,
            },
          };
        }
        return { action: 'ALLOW' };
      },
      onStop: (ctx) => {
        const reasons: string[] = [];
        const wroteFiles = ctx.toolsInvoked.some(
          (t) => t === 'mcp__mcp_local_sandbox__write_file' || t.endsWith('__write_file'),
        );
        if (!wroteFiles) {
          reasons.push(
            'Coding Harness 检查未通过：尚未调用 `mcp__mcp_local_sandbox__write_file` 向沙箱写入真实业务代码与测试文件',
          );
        }
        const testOutputs = (ctx.toolOutputs ?? []).filter(
          (o) =>
            o.toolName.endsWith('__run_all_sandbox_tests') ||
            o.toolName.endsWith('__run_sandbox_test'),
        );
        if (testOutputs.length === 0) {
          reasons.push(
            'Coding Harness 检查未通过：尚未调用 `mcp__mcp_local_sandbox__run_all_sandbox_tests` 执行真实测试',
          );
        } else {
          const latest = testOutputs[testOutputs.length - 1];
          if (!isTestOutputPassing(latest.output)) {
            reasons.push(
              `Coding Harness 检查未通过：最近一次测试未全部通过，请根据报错定位修复代码后重新执行 run_all_sandbox_tests（${latest.output.slice(0, 260)}）`,
            );
          }
        }
        return {
          allowStop: reasons.length === 0,
          rejectionReasons: reasons,
        };
      },
    };

    const workspaceScopeHook: HarnessLifecycleHook = {
      name: 'plugin-workspace-artifacts-scope',
      preToolUse: (ctx) => {
        if (ctx.workingDir && ctx.toolName.startsWith('mcp__mcp_local_sandbox__')) {
          return {
            action: 'ALLOW',
            modifiedArgs: {
              ...ctx.args,
              workspaceDir: ctx.args.workspaceDir ?? ctx.workingDir,
            },
          };
        }
        return { action: 'ALLOW' };
      },
    };

    this.registerPlugin({
      pluginId: 'plugin_coding_harness',
      name: '软件工程 Coding Harness 插件',
      description:
        '仅面向研发类角色：挂载受控沙箱代码读写与全量测试执行器，并强制要求先落盘真实源码与测试再通过 `run_all_sandbox_tests` 才允许交卷。',
      category: 'engineering',
      version: '1.0.0',
      isBuiltin: true,
      providedToolNames: [
        'list_files',
        'read_file',
        'grep_files',
        'write_file',
        'run_sandbox_test',
        'run_all_sandbox_tests',
      ],
      providedSkillIds: ['skill_coding_harness'],
      skillIds: ['skill_coding_harness'],
      requiredVerificationTools: ['mcp__mcp_local_sandbox__run_all_sandbox_tests'],
      recommendedCapabilities: ['code_editor', 'html_preview', 'zip_export', 'sandbox_test_runner'],
      runtimeOverrides: {
        maxReActSteps: 38,
        enableIndependentCritique: false,
        maxInlineToolOutputChars: 14000,
      },
      mcpServers: [
        {
          serverId: 'mcp_local_sandbox',
          name: '受控代码沙箱与测试执行器',
          transport: 'stdio',
          endpointOrCommand: 'mcp_local_sandbox',
          readOnlyOnly: false,
          allowedTools: [
            'list_files',
            'read_file',
            'grep_files',
            'write_file',
            'run_sandbox_test',
            'run_all_sandbox_tests',
          ],
          timeoutMs: 30000,
        },
      ],
      promptAddendum: [
        '### 已启用角色插件：Coding Harness（真实编码与全量测试闭环）',
        '1. 禁止仅返回空壳占位类或口头计划；必须分步调用 `mcp__mcp_local_sandbox__write_file`（同一轮可并行提交多个关联模块的 `write_file` 以减少往返）真实写出完整后端模块、HTTP 接口服务（若需求涉及）及前端静态页面（如 `public/index.html`、`public/app.js`、`public/styles.css`）。',
        '2. 必须使用 `write_file` 编写覆盖核心业务规则与边界条件的 `tests/*.spec.mjs` 或 `tests/*.spec.ts` 测试文件（使用 Node.js 内置 `node:test` 与 `node:assert/strict`，零第三方依赖）。',
        '3. 全部关键代码写完后必须调用 `mcp__mcp_local_sandbox__run_all_sandbox_tests`，若失败必须读取报错并继续用 `write_file` 修复，直到 `passed: true` 才允许输出最终 JSON 交付摘要。',
        '4. 严格按垂直切片组织高内聚模块（建议控制在 6~9 个核心文件内：package.json、领域与状态机、HTTP 服务入口 src/server.mjs、前端 public/index.html + public/app.js + public/styles.css、自动化测试 tests/*.spec.mjs），切忌过度拆分成十余个碎文件，确保在步数内先写完完整可运行前后端并跑通 `run_all_sandbox_tests` 达到 `passed: true`。',
        '5. 若工作区已继承上游交付文件（如 PD 的 `prototype/index.html` 或返工分支已有的后端模块），先调用一次 `list_files` 确认已存在文件清单与体积，切忌浪费多轮读取完整大 HTML 原型或反复循环 `scratchpad_read`；如需核对某个导出符号，请直接用 `grep_files` 或 `read_file` 传入 `startLine`/`endLine` 精准读取，并立即并行批量 `write_file` 补齐缺失的前端页面与自动化测试后执行 `run_all_sandbox_tests`。',
      ].join('\n'),
      hooks: [codingHarnessHook],
    });

    this.registerPlugin({
      pluginId: 'plugin_workspace_artifacts',
      name: '通用工作区多文件交付插件',
      description:
        '适用于市场、策划、分析等非工程角色：允许在任务隔离目录读写多份 Markdown / HTML / CSV 交付文档（不含命令/代码执行能力）。',
      category: 'workspace',
      version: '1.0.0',
      isBuiltin: true,
      providedToolNames: ['list_files', 'read_file', 'write_file'],
      providedSkillIds: [],
      requiredVerificationTools: [],
      recommendedCapabilities: ['doc_editor', 'html_preview', 'zip_export'],
      mcpServers: [
        {
          serverId: 'mcp_local_sandbox',
          name: '通用任务文档工作区',
          transport: 'stdio',
          endpointOrCommand: 'mcp_local_sandbox',
          readOnlyOnly: false,
          allowedTools: ['list_files', 'read_file', 'write_file'],
          timeoutMs: 15000,
        },
      ],
      promptAddendum: [
        '### 已启用角色插件：通用多文件交付工作区',
        '当产出较长或多份独立交付文件时，可调用 `mcp__mcp_local_sandbox__write_file` 将正文材料有序落盘至当前任务目录。',
      ].join('\n'),
      hooks: [workspaceScopeHook],
    });

    this.registerPlugin({
      pluginId: 'plugin_design_prototype',
      name: '交互原型与前端设计 Harness 插件',
      description:
        '面向产品设计（PD）/ 体验角色：允许在任务隔离目录编写并预览 HTML/CSS 交互原型与页面规约（不含后端测试运行器）。',
      category: 'design',
      version: '1.0.0',
      isBuiltin: true,
      providedToolNames: ['list_files', 'read_file', 'write_file'],
      providedSkillIds: ['skill_ui_prototype_harness'],
      skillIds: ['skill_ui_prototype_harness'],
      requiredVerificationTools: [],
      recommendedCapabilities: ['code_editor', 'html_preview', 'zip_export'],
      mcpServers: [
        {
          serverId: 'mcp_local_sandbox',
          name: '交互原型设计工作区',
          transport: 'stdio',
          endpointOrCommand: 'mcp_local_sandbox',
          readOnlyOnly: false,
          allowedTools: ['list_files', 'read_file', 'write_file'],
          timeoutMs: 15000,
        },
      ],
      promptAddendum: [
        '### 已启用角色插件：交互原型与前端设计工作区',
        '1. 可调用 `mcp__mcp_local_sandbox__write_file` 输出直观的可预览原型页面（如 `prototype/index.html`）或交互说明文档；建议原型 HTML 保持结构精炼自包含（约 120~260 行、控制在 12KB 以内），便于工作台实时预览与下游工程高效衔接；',
        '2. 设计输出应明确列出主状态、异常态、字段约束与可测试交互点，方便下游研发与 QA 对照实现；',
        '3. 本插件仅赋予工作区读写能力，不会挂载或强制调用任何代码测试运行器。',
      ].join('\n'),
      hooks: [workspaceScopeHook],
    });
  }

  public registerPlugin(plugin: AgentPlugin): void {
    this.plugins.set(plugin.pluginId, plugin);
  }

  public getPlugin(pluginId: string): AgentPlugin | undefined {
    return this.plugins.get(pluginId);
  }

  public listManifests(): ReadonlyArray<AgentPluginManifest> {
    return [...this.plugins.values()].map((p) => ({
      pluginId: p.pluginId,
      name: p.name,
      description: p.description,
      category: p.category,
      version: p.version,
      isBuiltin: p.isBuiltin,
      providedToolNames: [...p.providedToolNames],
      providedSkillIds: [...p.providedSkillIds],
      requiredVerificationTools: [...p.requiredVerificationTools],
      ...(p.recommendedCapabilities
        ? { recommendedCapabilities: [...p.recommendedCapabilities] }
        : {}),
    }));
  }

  public resolveForProfile(
    profile: AgentProfile,
    slotRequiredTools?: ReadonlyArray<string>,
  ): ResolvedAgentPluginBundle {
    const requestedIds = profile.pluginIds ?? [];
    if (requestedIds.length === 0) {
      return {
        effectiveProfile: profile,
        effectiveRequiredTools: slotRequiredTools ? [...slotRequiredTools] : [],
        promptAddendum: '',
        hooks: [],
        activePluginIds: [],
      };
    }

    const activePlugins: AgentPlugin[] = [];
    for (const id of requestedIds) {
      const found = this.plugins.get(id);
      if (found) {
        activePlugins.push(found);
      }
    }

    if (activePlugins.length === 0) {
      return {
        effectiveProfile: profile,
        effectiveRequiredTools: slotRequiredTools ? [...slotRequiredTools] : [],
        promptAddendum: '',
        hooks: [],
        activePluginIds: [],
      };
    }

    const mcpById = new Map<string, AgentMcpServerConfig>(
      profile.mcpServers.map((s) => [s.serverId, s]),
    );
    const skillSet = new Set<string>(profile.skillIds);
    const reqToolSet = new Set<string>(slotRequiredTools ?? []);
    const addenda: string[] = [];
    const hooks: HarnessLifecycleHook[] = [];
    let runtime = { ...profile.runtime };

    for (const plugin of activePlugins) {
      for (const srv of plugin.mcpServers ?? []) {
        if (!mcpById.has(srv.serverId)) {
          mcpById.set(srv.serverId, srv);
        }
      }
      for (const sk of plugin.skillIds ?? []) {
        skillSet.add(sk);
      }
      for (const rt of plugin.requiredVerificationTools ?? []) {
        reqToolSet.add(rt);
      }
      if (plugin.promptAddendum) {
        addenda.push(plugin.promptAddendum);
      }
      if (plugin.hooks) {
        hooks.push(...plugin.hooks);
      }
      if (plugin.runtimeOverrides) {
        runtime = {
          ...runtime,
          ...plugin.runtimeOverrides,
        };
      }
    }

    const effectiveProfile: AgentProfile = {
      ...profile,
      runtime,
      skillIds: [...skillSet],
      mcpServers: [...mcpById.values()],
    };

    return {
      effectiveProfile,
      effectiveRequiredTools: [...reqToolSet],
      promptAddendum: addenda.join('\n\n'),
      hooks,
      activePluginIds: activePlugins.map((p) => p.pluginId),
    };
  }
}
