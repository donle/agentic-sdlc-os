/**
 * @file reviewSurfaces.ts
 * @description 按槽位上的 Agent 插件决定审核台要不要打开代码编辑器或 HTML 原型。
 * 原型文件优先读这次运行目录里的 prototype/index.html，而不是交付摘要里的线框字段。
 */

export type ReviewSurfaceId = 'code_editor' | 'html_preview';

export interface ReviewAgentRef {
  readonly agentId: string;
  readonly legacyRoleCode?: string;
  readonly isBuiltinPreset?: boolean;
  readonly pluginIds?: ReadonlyArray<string>;
}

export interface ReviewPluginRef {
  readonly pluginId: string;
  readonly recommendedCapabilities?: ReadonlyArray<string>;
}

export interface ReviewBlueprintRef {
  readonly nodes: ReadonlyArray<{
    readonly nodeId: string;
    readonly boundAgentId: string | null;
  }>;
}

export interface SandboxFileRef {
  readonly relativePath: string;
}

const STAGE_LEGACY_ROLE: Readonly<Record<string, string>> = {
  STAGE_1_PM: 'PM_AGENT',
  STAGE_2_PD: 'PD_AGENT',
  STAGE_3A_TECH_SPEC: 'TECH_LEAD_AGENT',
  STAGE_3B_ENGINEER: 'ENGINEER_AGENT',
  STAGE_4_QA: 'QA_AGENT',
  STAGE_5_DA: 'DA_AGENT',
};

export function resolveStageAgentId(params: {
  stageId: string;
  blueprint?: ReviewBlueprintRef | null;
  agents?: ReadonlyArray<ReviewAgentRef>;
}): string | null {
  const bound = params.blueprint?.nodes.find(
    (node) => node.nodeId === params.stageId,
  )?.boundAgentId;
  if (bound) {
    return bound;
  }
  const legacyRole = STAGE_LEGACY_ROLE[params.stageId];
  if (!legacyRole || !params.agents) {
    return null;
  }
  const matches = params.agents.filter((agent) => agent.legacyRoleCode === legacyRole);
  const builtin = matches.find((agent) => agent.isBuiltinPreset);
  return (builtin ?? matches[0])?.agentId ?? null;
}

export function resolveStageReviewSurfaces(params: {
  stageId: string;
  blueprint?: ReviewBlueprintRef | null;
  agents?: ReadonlyArray<ReviewAgentRef>;
  plugins?: ReadonlyArray<ReviewPluginRef>;
}): ReviewSurfaceId[] {
  const agentId = resolveStageAgentId(params);
  const agent = params.agents?.find((item) => item.agentId === agentId);
  if (!agent) {
    return [];
  }
  const found = new Set<ReviewSurfaceId>();
  for (const pluginId of agent.pluginIds ?? []) {
    const manifest = params.plugins?.find((plugin) => plugin.pluginId === pluginId);
    for (const capability of manifest?.recommendedCapabilities ?? []) {
      if (capability === 'code_editor' || capability === 'html_preview') {
        found.add(capability);
      }
    }
  }
  const ordered: ReviewSurfaceId[] = [];
  if (found.has('code_editor')) {
    ordered.push('code_editor');
  }
  if (found.has('html_preview')) {
    ordered.push('html_preview');
  }
  return ordered;
}

export function selectPrototypeRelativePath(files: ReadonlyArray<SandboxFileRef>): string | null {
  const normalized = files.map((file) => file.relativePath.replace(/\\/g, '/'));
  const exact = normalized.find(
    (filePath) => filePath === 'prototype/index.html' || filePath.endsWith('/prototype/index.html'),
  );
  if (exact) {
    return exact;
  }
  return (
    normalized.find((filePath) => {
      const lower = filePath.toLowerCase();
      return lower.endsWith('.html') || lower.endsWith('.htm');
    }) ?? null
  );
}

export interface PrototypeFileRequest {
  readonly runId: string;
  readonly branchId: string;
  readonly path: string;
}

/** 原型页要请求的是该次运行工作区里的 HTML，而不是线框 JSON。 */
export function resolvePrototypeFileRequest(params: {
  runId: string;
  branchId: string;
  files: ReadonlyArray<SandboxFileRef>;
}): PrototypeFileRequest | null {
  const path = selectPrototypeRelativePath(params.files);
  if (!path) {
    return null;
  }
  return {
    runId: params.runId,
    branchId: params.branchId,
    path,
  };
}

/** 审核面板页签：code_editor →「代码」，html_preview →「原型」。 */
export function reviewTabIds(
  surfaces: ReadonlyArray<ReviewSurfaceId>,
): Array<'code' | 'prototype'> {
  const tabs: Array<'code' | 'prototype'> = [];
  if (surfaces.includes('code_editor')) {
    tabs.push('code');
  }
  if (surfaces.includes('html_preview')) {
    tabs.push('prototype');
  }
  return tabs;
}
