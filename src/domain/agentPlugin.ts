/**
 * @file agentPlugin.ts
 * @description 通用 Agent 角色插件扩展契约（Agent Role Plugin Architecture）：
 *
 * 将行业/岗位专属能力（如 Coding Harness、工作区多文件产出、法务核验等）抽象为可按需挂载的插件：
 * - 未挂载某插件的 Agent 不会感知该插件的工具、Prompt 约束或交卷闸门，保证通用底座绝对纯净；
 * - 任何内置或外部自定义插件只需实现 `AgentPlugin` 并注册到 `AgentPluginRegistry` 即可复用。
 */

import type { AgentMcpServerConfig, AgentProfile, AgentRuntimeConfig } from './agentProfile.ts';
import type { HarnessLifecycleHook } from '../agents/runtime/HarnessHooks.ts';

export type AgentPluginCategory =
  'engineering' | 'design' | 'workspace' | 'compliance' | 'research' | 'custom';

export type RecommendedWorkbenchCapabilityId =
  'code_editor' | 'html_preview' | 'doc_editor' | 'zip_export' | 'sandbox_test_runner';

export interface AgentPluginManifest {
  readonly pluginId: string;
  readonly name: string;
  readonly description: string;
  readonly category: AgentPluginCategory;
  readonly version: string;
  readonly isBuiltin: boolean;
  readonly providedToolNames: ReadonlyArray<string>;
  readonly providedSkillIds: ReadonlyArray<string>;
  readonly requiredVerificationTools: ReadonlyArray<string>;
  readonly recommendedCapabilities?: ReadonlyArray<RecommendedWorkbenchCapabilityId>;
}

export interface AgentPlugin extends AgentPluginManifest {
  readonly mcpServers?: ReadonlyArray<AgentMcpServerConfig>;
  readonly skillIds?: ReadonlyArray<string>;
  readonly promptAddendum?: string;
  readonly runtimeOverrides?: Partial<AgentRuntimeConfig>;
  readonly hooks?: ReadonlyArray<HarnessLifecycleHook>;
}

export interface ResolvedAgentPluginBundle {
  readonly effectiveProfile: AgentProfile;
  readonly effectiveRequiredTools: ReadonlyArray<string>;
  readonly promptAddendum: string;
  readonly hooks: ReadonlyArray<HarnessLifecycleHook>;
  readonly activePluginIds: ReadonlyArray<string>;
}
