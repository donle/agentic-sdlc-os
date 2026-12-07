/**
 * @file agentProfile.ts
 * @description 独立可配置的 Agent 资产领域模型：
 * - `AgentProfile`：脱离具体工作流独立存在，可单独绑定知识库（KB）、渐进式 Skill、专属 MCP Server、模型策略与上岗评测集；
 * - `SkillDefinition`：渐进式按需披露的技能包（SOP + 反例 + 自检验收清单）；
 * - `KnowledgeBaseDescriptor` / `KnowledgeDocumentChunk`：按 Agent/KB 隔离的正向知识库模型；
 * - `AgentEvalCase` / `AgentEvalReport`：单 Agent 上岗评测与培训回归模型。
 */

import { ModelRoutingTier } from './enums.ts';

export type AgentProfileStatus = 'DRAFT' | 'TRAINING' | 'READY' | 'ARCHIVED';
export type AgentRuntimeType = 'builtin' | 'acp';
export type SkillLoadMode = 'ALWAYS' | 'ON_DEMAND';

export interface AgentAvatarConfig {
  readonly emoji: string;
  readonly accentColor: string;
  readonly roleTitle: string;
  readonly personName?: string;
}

export interface AgentMcpServerConfig {
  readonly serverId: string;
  readonly name: string;
  readonly transport: 'http' | 'stdio';
  /** transport='http' 时为 JSON-RPC 端点 URL；transport='stdio' 时为可执行命令 */
  readonly endpointOrCommand: string;
  readonly args?: ReadonlyArray<string>;
  /** 仅保存环境变量名称（如 MCP_JIRA_TOKEN），禁止明文落库 */
  readonly authEnvKey?: string;
  /** 允许该 Agent 调用的工具名白名单（为空或未配置 = 允许该服务器全部已发现工具） */
  readonly allowedTools?: ReadonlyArray<string>;
  /** 强制只读策略：拒绝可能含写/删语义的工具名 */
  readonly readOnlyOnly?: boolean;
  readonly timeoutMs?: number;
}

export interface AgentModelPolicy {
  readonly primaryTier: ModelRoutingTier;
  /** 用于工具结果摘要、上下文压缩、格式修复的轻量本地模型层级 */
  readonly helperTier?: ModelRoutingTier;
  readonly escalateOnStagnation: boolean;
  readonly temperature?: number;
}

export interface AgentRuntimeConfig {
  readonly type: AgentRuntimeType;
  /** 自建 ReAct Tool-Calling 最大步数（默认 8） */
  readonly maxReActSteps: number;
  /** 交卷前是否启用干净上下文独立盲审自查（Self-Critique） */
  readonly enableIndependentCritique: boolean;
  /** 是否开启内置工作区/笔记原语工具 */
  readonly enableScratchpad?: boolean;
  /** 单条工具返回允许直接内联在上下文中的最大字符数（默认 2400，编码场景可调大减少 scratchpad 分片往返） */
  readonly maxInlineToolOutputChars?: number;
  /** 仅 type='acp' 时使用：外部 ACP Agent 启动命令与参数 */
  readonly acpCommand?: string;
  readonly acpArgs?: ReadonlyArray<string>;
  /** 仅 type='acp' 时使用：强制劫持外部进程的模型端点至本地脱敏网关 */
  readonly enforceLocalGateway?: boolean;
}

export interface AgentEvalCase {
  readonly caseId: string;
  readonly name: string;
  readonly inputTitle: string;
  readonly inputSummary: string;
  readonly requirements: Readonly<Record<string, string>>;
  readonly upstreamSummaries?: ReadonlyArray<{
    readonly stageId: string;
    readonly summary: string;
  }>;
  /** 期望输出 JSON 字符串化后必须包含的关键词 */
  readonly mustIncludeTerms?: ReadonlyArray<string>;
  /** 期望输出中严禁出现的词 */
  readonly forbiddenTerms?: ReadonlyArray<string>;
  /** 期望至少触发的内部/MCP 工具名 */
  readonly expectedToolCalls?: ReadonlyArray<string>;
  /** 额外覆盖的输出 JSON Schema */
  readonly outputSchemaOverride?: Record<string, unknown>;
}

export interface AgentEvalCaseResult {
  readonly caseId: string;
  readonly name: string;
  readonly passed: boolean;
  readonly score: number;
  readonly violations: ReadonlyArray<string>;
  readonly toolsInvoked: ReadonlyArray<string>;
  readonly tokensConsumed: number;
  readonly durationMs: number;
}

export interface AgentEvalReport {
  readonly evalRunId: string;
  readonly agentId: string;
  readonly passedCases: number;
  readonly totalCases: number;
  readonly passRate: number;
  readonly readyRecommended: boolean;
  readonly results: ReadonlyArray<AgentEvalCaseResult>;
  readonly createdAtIso: string;
}

export interface AgentProfile {
  readonly agentId: string;
  readonly name: string;
  readonly description: string;
  readonly avatar: AgentAvatarConfig;
  readonly status: AgentProfileStatus;
  /** 是否系统内置预设（如 PM/PD/TechLead/Engineer/QA/DA，允许编辑副本或覆写配置） */
  readonly isBuiltinPreset?: boolean;
  /** 兼容旧 SDLC 角色标识（可选） */
  readonly legacyRoleCode?: string;
  /** 若由配置市集安装，记录来源条目；内置预设没有此字段 */
  readonly sourceListingId?: string;
  readonly personaSystemPrompt: string;
  readonly modelPolicy: AgentModelPolicy;
  readonly runtime: AgentRuntimeConfig;
  readonly knowledgeBaseIds: ReadonlyArray<string>;
  readonly skillIds: ReadonlyArray<string>;
  readonly mcpServers: ReadonlyArray<AgentMcpServerConfig>;
  readonly pluginIds?: ReadonlyArray<string>;
  readonly defaultOutputSchema?: Record<string, unknown>;
  readonly evalCases: ReadonlyArray<AgentEvalCase>;
  readonly capabilities?: ReadonlyArray<string>;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
}

export interface SkillDefinition {
  readonly skillId: string;
  readonly name: string;
  /** 常驻 System Prompt 的一句话简介（渐进式披露目录项） */
  readonly summary: string;
  readonly loadMode: SkillLoadMode;
  readonly triggerHints: ReadonlyArray<string>;
  /** 完整操作 SOP、输出模板与避坑反例 */
  readonly instructionMarkdown: string;
  /** 供独立盲审自查（Self-Critique）逐条核验的验收清单 */
  readonly acceptanceChecklist: ReadonlyArray<string>;
  readonly requiredMcpTools?: ReadonlyArray<string>;
  readonly version: string;
  readonly updatedAtIso: string;
}

export interface KnowledgeBaseDescriptor {
  readonly kbId: string;
  readonly name: string;
  readonly description: string;
  readonly ownerAgentId?: string | null;
  readonly tags: ReadonlyArray<string>;
  readonly documentCount: number;
  readonly chunkCount: number;
  readonly createdAtIso: string;
  readonly updatedAtIso: string;
}

export interface KnowledgeDocumentChunk {
  readonly chunkId: string;
  readonly kbId: string;
  readonly documentId: string;
  readonly documentTitle: string;
  readonly chunkIndex: number;
  readonly content: string;
  readonly tags: ReadonlyArray<string>;
  readonly embedding: ReadonlyArray<number>;
  readonly embeddingSource: 'HASH_FALLBACK' | 'REAL_EMBEDDING';
  readonly createdAtIso: string;
}

const AGENT_ID_PATTERN = /^[a-zA-Z][a-zA-Z0-9_-]{1,63}$/;

export function validateAgentProfile(profile: Partial<AgentProfile>): ReadonlyArray<string> {
  const errors: string[] = [];
  const agentId = String(profile.agentId ?? '').trim();
  if (!agentId || !AGENT_ID_PATTERN.test(agentId)) {
    errors.push('agentId 非法：需字母开头，2-64 位 [a-zA-Z0-9_-]');
  }
  if (!String(profile.name ?? '').trim()) {
    errors.push('Agent 名称 (name) 不能为空');
  }
  if (!String(profile.personaSystemPrompt ?? '').trim()) {
    errors.push('Agent 角色系统指令 (personaSystemPrompt) 不能为空');
  }
  const rt = profile.runtime;
  if (rt) {
    if (rt.type !== 'builtin' && rt.type !== 'acp') {
      errors.push(`不支持的 runtime.type: ${String(rt.type)}`);
    }
    if (rt.type === 'acp' && !String(rt.acpCommand ?? '').trim()) {
      errors.push('runtime.type 为 acp 时必须配置 acpCommand');
    }
    if (!Number.isFinite(rt.maxReActSteps) || rt.maxReActSteps < 1 || rt.maxReActSteps > 30) {
      errors.push('runtime.maxReActSteps 必须在 1 到 30 之间');
    }
  }
  for (const mcp of profile.mcpServers ?? []) {
    if (!String(mcp.serverId ?? '').trim() || !String(mcp.endpointOrCommand ?? '').trim()) {
      errors.push(`MCP 配置 [${mcp.name || '(未命名)'}] 缺少 serverId 或 endpointOrCommand`);
    }
  }
  return errors;
}

export function createDefaultAgentProfile(params: {
  agentId: string;
  name: string;
  description?: string;
  personaSystemPrompt: string;
  primaryTier?: ModelRoutingTier;
  avatar?: Partial<AgentAvatarConfig>;
  status?: AgentProfileStatus;
  knowledgeBaseIds?: ReadonlyArray<string>;
  skillIds?: ReadonlyArray<string>;
  mcpServers?: ReadonlyArray<AgentMcpServerConfig>;
  pluginIds?: ReadonlyArray<string>;
  defaultOutputSchema?: Record<string, unknown>;
  evalCases?: ReadonlyArray<AgentEvalCase>;
  capabilities?: ReadonlyArray<string>;
  isBuiltinPreset?: boolean;
  legacyRoleCode?: string;
  sourceListingId?: string;
  runtime?: Partial<AgentRuntimeConfig>;
}): AgentProfile {
  const now = new Date().toISOString();
  return {
    agentId: params.agentId.trim(),
    name: params.name.trim(),
    description: (params.description ?? '').trim() || `${params.name.trim()} 专长智能体`,
    avatar: {
      emoji: params.avatar?.emoji ?? '🤖',
      accentColor: params.avatar?.accentColor ?? '#0284c7',
      roleTitle: params.avatar?.roleTitle ?? params.name.trim(),
      ...(params.avatar?.personName ? { personName: params.avatar.personName } : {}),
    },
    status: params.status ?? 'DRAFT',
    ...(params.isBuiltinPreset !== undefined ? { isBuiltinPreset: params.isBuiltinPreset } : {}),
    ...(params.legacyRoleCode ? { legacyRoleCode: params.legacyRoleCode } : {}),
    ...(params.sourceListingId ? { sourceListingId: params.sourceListingId } : {}),
    personaSystemPrompt: params.personaSystemPrompt.trim(),
    modelPolicy: {
      primaryTier: params.primaryTier ?? ModelRoutingTier.HIGH_REASONING_HYBRID,
      helperTier: ModelRoutingTier.PRIVACY_SENSITIVE_LOCAL,
      escalateOnStagnation: true,
    },
    runtime: {
      type: params.runtime?.type ?? 'builtin',
      maxReActSteps: params.runtime?.maxReActSteps ?? 8,
      enableIndependentCritique: params.runtime?.enableIndependentCritique ?? true,
      enableScratchpad: params.runtime?.enableScratchpad ?? true,
      ...(params.runtime?.acpCommand ? { acpCommand: params.runtime.acpCommand } : {}),
      ...(params.runtime?.acpArgs ? { acpArgs: [...params.runtime.acpArgs] } : {}),
      ...(params.runtime?.enforceLocalGateway !== undefined
        ? { enforceLocalGateway: params.runtime.enforceLocalGateway }
        : {}),
    },
    knowledgeBaseIds: [...(params.knowledgeBaseIds ?? [])],
    skillIds: [...(params.skillIds ?? [])],
    mcpServers: [...(params.mcpServers ?? [])],
    ...(params.pluginIds ? { pluginIds: [...params.pluginIds] } : {}),
    ...(params.defaultOutputSchema ? { defaultOutputSchema: params.defaultOutputSchema } : {}),
    evalCases: [...(params.evalCases ?? [])],
    ...(params.capabilities ? { capabilities: [...params.capabilities] } : {}),
    createdAtIso: now,
    updatedAtIso: now,
  };
}
