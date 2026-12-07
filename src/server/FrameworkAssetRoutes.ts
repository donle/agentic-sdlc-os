/**
 * @file FrameworkAssetRoutes.ts
 * @description Phase 5 服务端 REST API 路由模块：
 * 承载独立 Agent 资产配置/MCP探测/Playground单测/上岗评测、正向知识库管理、
 * 渐进式 Skill 管理、以及自定义工作流蓝图与槽位模块化装配（支持留空与一键启动）。
 */

import type * as http from 'node:http';

import {
  createDefaultAgentProfile,
  type AgentProfile,
  type AgentProfileStatus,
} from '../domain/agentProfile.ts';
import { ProjectProposalContract } from '../domain/contracts.ts';
import { SystemPermissionCode } from '../domain/rbac.ts';
import { BUILTIN_RECOMMENDED_SQUADS, getRecommendedSquadById } from '../domain/recommendedSquad.ts';
import {
  BUILTIN_MARKETPLACE_AGENTS,
  BUILTIN_MARKETPLACE_SQUADS,
} from '../domain/marketplaceCatalog.ts';
import {
  DEFAULT_WORKFLOW_TOKEN_BUDGET,
  resolveDefaultTokenBudgetLimit,
  type WorkflowBlueprint,
} from '../domain/workflowBlueprint.ts';
import type { WorkflowOrchestratorFacade } from '../engine/WorkflowOrchestratorFacade.ts';

export interface FrameworkRouteContext {
  readonly method: string;
  readonly pathname: string;
  readonly body: Record<string, unknown>;
  readonly actorUserId: string;
  readonly impersonatedByLabel?: string;
  readonly orchestrator: WorkflowOrchestratorFacade;
  readonly res: http.ServerResponse;
  readonly sendJson: (res: http.ServerResponse, status: number, data: unknown) => void;
  readonly onRunStarted: (runId: string) => void;
  readonly broadcastState: (runId: string) => void;
}

function assertReadAccess(ctx: FrameworkRouteContext): void {
  if (process.env.AUTH_DISABLED !== 'true') {
    ctx.orchestrator.rbacService.assertHasPermission(
      ctx.actorUserId,
      SystemPermissionCode.VIEW_SHARED_WORKFLOW,
    );
  }
}

function assertComposeAccess(ctx: FrameworkRouteContext): void {
  if (process.env.AUTH_DISABLED !== 'true') {
    ctx.orchestrator.rbacService.assertHasPermission(
      ctx.actorUserId,
      SystemPermissionCode.COMPOSE_SQUAD,
    );
  }
}

function assertManageAccess(ctx: FrameworkRouteContext): void {
  if (process.env.AUTH_DISABLED !== 'true') {
    ctx.orchestrator.rbacService.assertHasPermission(
      ctx.actorUserId,
      SystemPermissionCode.MANAGE_WORKFLOW_DSL_AND_GUARDRAILS,
    );
  }
}

export async function tryHandleFrameworkAssetRoute(ctx: FrameworkRouteContext): Promise<boolean> {
  const { method, pathname, body, orchestrator, res, sendJson } = ctx;

  // =========================
  // 1. 独立 Agent 资产与培训台
  // =========================
  if (method === 'GET' && pathname === '/api/plugins') {
    assertReadAccess(ctx);
    sendJson(res, 200, {
      ok: true,
      data: { plugins: orchestrator.pluginRegistry.listManifests() },
    });
    return true;
  }

  if (method === 'GET' && pathname === '/api/marketplace/agents') {
    assertReadAccess(ctx);
    sendJson(res, 200, {
      ok: true,
      data: { agents: BUILTIN_MARKETPLACE_AGENTS },
    });
    return true;
  }

  if (method === 'GET' && pathname === '/api/marketplace/squads') {
    assertReadAccess(ctx);
    sendJson(res, 200, {
      ok: true,
      data: { squads: BUILTIN_MARKETPLACE_SQUADS },
    });
    return true;
  }

  const marketplaceAgentInstall = /^\/api\/marketplace\/agents\/([^/]+)\/install$/.exec(pathname);
  if (method === 'POST' && marketplaceAgentInstall) {
    assertComposeAccess(ctx);
    const listingId = decodeURIComponent(marketplaceAgentInstall[1]);
    try {
      const agent = orchestrator.marketplace.installAgent(listingId);
      orchestrator.persistFrameworkAssets();
      sendJson(res, 200, { ok: true, data: { agent } });
    } catch (err) {
      const message = err instanceof Error ? err.message : '安装 Agent 失败';
      sendJson(res, message.startsWith('未找到') ? 404 : 400, { ok: false, error: message });
    }
    return true;
  }

  if (method === 'POST' && pathname === '/api/marketplace/compose') {
    assertComposeAccess(ctx);
    const rawSlots = Array.isArray(body.slots) ? body.slots : [];
    const slots = rawSlots.map((item) => {
      const row = item as Record<string, unknown>;
      return { slotId: String(row.slotId ?? ''), listingId: String(row.listingId ?? '') };
    });
    try {
      const installed = orchestrator.marketplace.composeTeam({
        name: String(body.name ?? ''),
        slots,
      });
      orchestrator.persistFrameworkAssets();
      sendJson(res, 200, { ok: true, data: installed });
    } catch (err) {
      const message = err instanceof Error ? err.message : '组成小队失败';
      sendJson(res, message.startsWith('未找到') ? 404 : 400, { ok: false, error: message });
    }
    return true;
  }

  const marketplaceSquadInstall = /^\/api\/marketplace\/squads\/([^/]+)\/install$/.exec(pathname);
  if (method === 'POST' && marketplaceSquadInstall) {
    assertComposeAccess(ctx);
    const listingId = decodeURIComponent(marketplaceSquadInstall[1]);
    try {
      const installed = orchestrator.marketplace.installSquad(listingId);
      orchestrator.persistFrameworkAssets();
      sendJson(res, 200, { ok: true, data: installed });
    } catch (err) {
      const message = err instanceof Error ? err.message : '安装小队失败';
      sendJson(res, message.startsWith('未找到') ? 404 : 400, { ok: false, error: message });
    }
    return true;
  }

  if (method === 'GET' && pathname === '/api/teams') {
    assertReadAccess(ctx);
    sendJson(res, 200, {
      ok: true,
      data: { teams: orchestrator.teamConfigStore.listTeams() },
    });
    return true;
  }

  const teamItemMatch = /^\/api\/teams\/([^/]+)$/.exec(pathname);
  if (teamItemMatch && (method === 'PUT' || method === 'DELETE')) {
    assertComposeAccess(ctx);
    const teamId = decodeURIComponent(teamItemMatch[1]);
    try {
      if (method === 'DELETE') {
        orchestrator.marketplace.deleteTeam(teamId);
        orchestrator.persistFrameworkAssets();
        sendJson(res, 200, { ok: true, data: { deletedTeamId: teamId } });
        return true;
      }
      const rawSlots = Array.isArray(body.slots) ? body.slots : undefined;
      const slots = rawSlots?.map((item) => {
        const row = item as Record<string, unknown>;
        return { slotId: String(row.slotId ?? ''), agentId: String(row.agentId ?? '') };
      });
      const team = orchestrator.marketplace.updateTeam(teamId, {
        ...(body.name !== undefined ? { name: String(body.name) } : {}),
        ...(slots ? { slots } : {}),
      });
      orchestrator.persistFrameworkAssets();
      const blueprint = orchestrator.blueprintStore.getBlueprint(team.blueprintId);
      sendJson(res, 200, { ok: true, data: { team, blueprint } });
    } catch (err) {
      const message = err instanceof Error ? err.message : '更新小队失败';
      sendJson(res, message.startsWith('未找到') ? 404 : 400, { ok: false, error: message });
    }
    return true;
  }

  if (method === 'GET' && pathname === '/api/squads/recommended') {
    assertReadAccess(ctx);
    sendJson(res, 200, {
      ok: true,
      data: { squads: BUILTIN_RECOMMENDED_SQUADS },
    });
    return true;
  }

  const squadApplyMatch = /^\/api\/squads\/recommended\/([^/]+)\/apply$/.exec(pathname);
  if (method === 'POST' && squadApplyMatch) {
    assertManageAccess(ctx);
    const squadId = decodeURIComponent(squadApplyMatch[1]);
    const squad = getRecommendedSquadById(squadId);
    if (!squad) {
      sendJson(res, 404, { ok: false, error: `未找到系统推荐小组: ${squadId}` });
      return true;
    }

    const enableRecommendedPlugins = body.enableRecommendedPlugins !== false;
    const rawOverrides =
      body.pluginOverrides && typeof body.pluginOverrides === 'object'
        ? (body.pluginOverrides as Record<string, unknown>)
        : {};
    const updatedAgents: AgentProfile[] = [];

    if (enableRecommendedPlugins) {
      for (const roleSpec of squad.roles) {
        const profile = orchestrator.agentConfigStore.getProfile(roleSpec.agentId);
        if (!profile) {
          continue;
        }
        const overrideList = Array.isArray(rawOverrides[roleSpec.agentId])
          ? (rawOverrides[roleSpec.agentId] as unknown[]).map(String)
          : Array.isArray(rawOverrides[roleSpec.slotId])
            ? (rawOverrides[roleSpec.slotId] as unknown[]).map(String)
            : null;
        const requestedPlugins = (overrideList ?? roleSpec.recommendedPlugins).filter((pid) =>
          Boolean(orchestrator.pluginRegistry.getPlugin(pid)),
        );
        if (requestedPlugins.length === 0) {
          continue;
        }
        const merged = Array.from(new Set([...(profile.pluginIds ?? []), ...requestedPlugins]));
        const currentIds = profile.pluginIds ?? [];
        const hasNew = merged.some((id) => !currentIds.includes(id));
        if (hasNew) {
          const savedProfile = orchestrator.agentConfigStore.upsertProfile({
            ...profile,
            pluginIds: merged,
          });
          updatedAgents.push(savedProfile);
        }
      }
    }

    const blueprint = orchestrator.blueprintStore.getBlueprint(squad.blueprintId);
    if (!blueprint) {
      sendJson(res, 404, { ok: false, error: `推荐小组关联蓝图不存在: ${squad.blueprintId}` });
      return true;
    }
    orchestrator.persistFrameworkAssets();
    sendJson(res, 200, {
      ok: true,
      data: {
        squad,
        blueprint,
        updatedAgents,
      },
    });
    return true;
  }

  if (method === 'GET' && pathname === '/api/agents') {
    assertReadAccess(ctx);
    const profiles = orchestrator.agentConfigStore.listProfiles();
    const evalReports = orchestrator.playgroundService.exportEvalReports();
    sendJson(res, 200, { ok: true, data: { agents: profiles, evalReports } });
    return true;
  }

  if (method === 'POST' && pathname === '/api/agents') {
    assertManageAccess(ctx);
    const rawId = String(body.agentId ?? '').trim();
    const existing = rawId ? orchestrator.agentConfigStore.getProfile(rawId) : undefined;
    const base =
      existing ??
      createDefaultAgentProfile({
        agentId: rawId || `agent_${Date.now().toString(36)}`,
        name: String(body.name ?? '未命名 Agent'),
        personaSystemPrompt: String(body.personaSystemPrompt ?? '你是专职协作智能体。'),
      });

    const merged: AgentProfile = {
      ...base,
      ...(body.name !== undefined ? { name: String(body.name).trim() } : {}),
      ...(body.description !== undefined ? { description: String(body.description).trim() } : {}),
      ...(body.personaSystemPrompt !== undefined
        ? { personaSystemPrompt: String(body.personaSystemPrompt).trim() }
        : {}),
      ...(body.status !== undefined ? { status: String(body.status) as AgentProfileStatus } : {}),
      ...(body.avatar && typeof body.avatar === 'object'
        ? {
            avatar: {
              ...base.avatar,
              ...(body.avatar as Record<string, unknown>),
            } as AgentProfile['avatar'],
          }
        : {}),
      ...(body.modelPolicy && typeof body.modelPolicy === 'object'
        ? {
            modelPolicy: {
              ...base.modelPolicy,
              ...(body.modelPolicy as Record<string, unknown>),
            } as AgentProfile['modelPolicy'],
          }
        : {}),
      ...(body.runtime && typeof body.runtime === 'object'
        ? {
            runtime: {
              ...base.runtime,
              ...(body.runtime as Record<string, unknown>),
            } as AgentProfile['runtime'],
          }
        : {}),
      ...(Array.isArray(body.knowledgeBaseIds)
        ? { knowledgeBaseIds: body.knowledgeBaseIds.map(String) }
        : {}),
      ...(Array.isArray(body.skillIds) ? { skillIds: body.skillIds.map(String) } : {}),
      ...(Array.isArray(body.mcpServers)
        ? { mcpServers: body.mcpServers as AgentProfile['mcpServers'] }
        : {}),
      ...(Array.isArray(body.pluginIds) ? { pluginIds: body.pluginIds.map(String) } : {}),
      ...(body.defaultOutputSchema !== undefined
        ? {
            defaultOutputSchema:
              body.defaultOutputSchema && typeof body.defaultOutputSchema === 'object'
                ? (body.defaultOutputSchema as Record<string, unknown>)
                : undefined,
          }
        : {}),
      ...(Array.isArray(body.evalCases)
        ? { evalCases: body.evalCases as AgentProfile['evalCases'] }
        : {}),
      ...(Array.isArray(body.capabilities) ? { capabilities: body.capabilities.map(String) } : {}),
    };

    const saved = orchestrator.agentConfigStore.upsertProfile(merged);
    orchestrator.persistFrameworkAssets();
    sendJson(res, 200, { ok: true, data: { agent: saved } });
    return true;
  }

  const agentSubMatch = pathname.match(/^\/api\/agents\/([^/]+)(?:\/(.+))?$/);
  if (agentSubMatch) {
    const agentId = decodeURIComponent(agentSubMatch[1]);
    const subAction = agentSubMatch[2] ?? '';

    if (method === 'DELETE' && !subAction) {
      assertManageAccess(ctx);
      const deleted = orchestrator.agentConfigStore.deleteProfile(agentId);
      orchestrator.persistFrameworkAssets();
      sendJson(res, 200, { ok: true, data: { deleted, agentId } });
      return true;
    }

    if (method === 'POST' && subAction === 'status') {
      assertManageAccess(ctx);
      const status = String(body.status ?? 'READY') as AgentProfileStatus;
      const updated = orchestrator.agentConfigStore.updateStatus(agentId, status);
      orchestrator.persistFrameworkAssets();
      sendJson(res, 200, { ok: true, data: { agent: updated } });
      return true;
    }

    if (method === 'POST' && subAction === 'mcp/discover') {
      assertReadAccess(ctx);
      const profile = orchestrator.agentConfigStore.getProfile(agentId);
      if (!profile) {
        throw new Error(`未找到 Agent: [${agentId}]`);
      }
      const discovered = await orchestrator.mcpManager.discoverToolsForAgent(profile, {
        forceRefresh: true,
      });
      sendJson(res, 200, { ok: true, data: discovered });
      return true;
    }

    if (method === 'POST' && subAction === 'playground') {
      assertReadAccess(ctx);
      const rawReqs = (body.requirements as Record<string, string> | undefined) ?? {};
      const result = await orchestrator.playgroundService.runPlaygroundTest({
        agentId,
        slotName: body.slotName ? String(body.slotName) : undefined,
        responsibilityPrompt: body.responsibilityPrompt
          ? String(body.responsibilityPrompt)
          : undefined,
        title: String(body.title ?? '单 Agent 调试任务'),
        summary: String(body.summary ?? body.title ?? '验证单 Agent 能力'),
        requirements: rawReqs,
        upstreamSummaries: Array.isArray(body.upstreamSummaries)
          ? (body.upstreamSummaries as Array<{ stageId: string; summary: string }>)
          : undefined,
        humanDirective: body.humanDirective ? String(body.humanDirective) : null,
      });
      sendJson(res, 200, { ok: true, data: result });
      return true;
    }

    if (method === 'POST' && subAction === 'eval') {
      assertReadAccess(ctx);
      const report = await orchestrator.playgroundService.runEvalSuite(agentId);
      orchestrator.persistFrameworkAssets();
      sendJson(res, 200, { ok: true, data: report });
      return true;
    }

    if (method === 'GET' && subAction === 'skill-suggestions') {
      assertReadAccess(ctx);
      const suggestion = orchestrator.playgroundService.suggestSkillRefinement(agentId);
      sendJson(res, 200, { ok: true, data: suggestion });
      return true;
    }

    if (method === 'POST' && subAction === 'apply-skill-refinement') {
      assertManageAccess(ctx);
      const skillId = String(body.skillId ?? '').trim();
      const updatedSkill = orchestrator.playgroundService.applySkillRefinement(agentId, skillId);
      orchestrator.persistFrameworkAssets();
      sendJson(res, 200, { ok: true, data: { skill: updatedSkill } });
      return true;
    }

    if (method === 'POST' && subAction === 'auto-optimize') {
      assertManageAccess(ctx);
      const targetSkillId = String(body.targetSkillId ?? '').trim();
      const autoApply = Boolean(body.autoApply);
      const result = await orchestrator.playgroundService.autoOptimizeAgentSkill({
        agentId,
        targetSkillId,
        autoApply,
      });
      if (result.applied) {
        orchestrator.persistFrameworkAssets();
      }
      sendJson(res, 200, { ok: true, data: result });
      return true;
    }
  }

  // =========================
  // 1b. Meta-Architect 蓝图自生成 & 事中断点审批 & 动态重规划
  // =========================
  if (method === 'POST' && pathname === '/api/architect/synthesize') {
    assertManageAccess(ctx);
    const result = await orchestrator.metaArchitect.synthesizeBlueprint({
      businessGoal: String(body.businessGoal ?? ''),
      blueprintId: body.blueprintId ? String(body.blueprintId) : undefined,
      blueprintName: body.blueprintName ? String(body.blueprintName) : undefined,
      autoBindReadyAgents: body.autoBindReadyAgents !== false,
    });
    if (body.saveDraft !== false) {
      const knownIds = new Set(orchestrator.agentConfigStore.listProfiles().map((p) => p.agentId));
      orchestrator.blueprintStore.upsertBlueprint(result.blueprint, knownIds);
      orchestrator.persistFrameworkAssets();
    }
    sendJson(res, 200, { ok: true, data: result });
    return true;
  }

  if (method === 'GET' && pathname === '/api/checkpoints') {
    assertReadAccess(ctx);
    const items = orchestrator.builtinRuntime.checkpointStore.listCheckpoints();
    sendJson(res, 200, { ok: true, data: { checkpoints: items } });
    return true;
  }

  const chkMatch = pathname.match(/^\/api\/checkpoints\/([^/]+)\/resolve$/);
  if (method === 'POST' && chkMatch) {
    assertManageAccess(ctx);
    const checkpointId = decodeURIComponent(chkMatch[1]);
    const runState = await orchestrator.resolveToolCheckpointAndResume({
      checkpointId,
      approved: body.approved !== false,
      actorUserId: ctx.actorUserId,
      comment: body.comment ? String(body.comment) : undefined,
    });
    const state = orchestrator.buildWorkbenchDashboardState(runState.runId, ctx.actorUserId);
    ctx.broadcastState(runState.runId);
    sendJson(res, 200, { ok: true, data: state });
    return true;
  }

  const replanMatch = pathname.match(/^\/api\/runs\/([^/]+)\/replan$/);
  if (method === 'POST' && replanMatch) {
    assertManageAccess(ctx);
    const runId = decodeURIComponent(replanMatch[1]);
    const runState = await orchestrator.replanInsertNode({
      runId,
      beforeNodeId: String(body.beforeNodeId ?? ''),
      newNode: body.newNode as import('../domain/workflowBlueprint.ts').WorkflowSlotNode,
      actorUserId: ctx.actorUserId,
      reason: body.reason ? String(body.reason) : undefined,
    });
    const state = orchestrator.buildWorkbenchDashboardState(runState.runId, ctx.actorUserId);
    ctx.broadcastState(runState.runId);
    sendJson(res, 200, { ok: true, data: state });
    return true;
  }

  // =========================
  // 2. 正向知识库（KB）管理
  // =========================
  if (method === 'GET' && pathname === '/api/knowledge-bases') {
    assertReadAccess(ctx);
    const list = orchestrator.kbEngine.listKnowledgeBases().map((kb) => ({
      ...kb,
      documents: orchestrator.kbEngine.listDocuments(kb.kbId),
    }));
    sendJson(res, 200, { ok: true, data: { knowledgeBases: list } });
    return true;
  }

  if (method === 'POST' && pathname === '/api/knowledge-bases') {
    assertManageAccess(ctx);
    const kb = orchestrator.kbEngine.createKnowledgeBase({
      kbId: body.kbId ? String(body.kbId) : undefined,
      name: String(body.name ?? ''),
      description: body.description ? String(body.description) : undefined,
      ownerAgentId: body.ownerAgentId ? String(body.ownerAgentId) : null,
      tags: Array.isArray(body.tags) ? body.tags.map(String) : undefined,
    });
    orchestrator.persistFrameworkAssets();
    sendJson(res, 200, { ok: true, data: { knowledgeBase: kb } });
    return true;
  }

  const kbMatch = pathname.match(/^\/api\/knowledge-bases\/([^/]+)(?:\/(.+))?$/);
  if (kbMatch) {
    const kbId = decodeURIComponent(kbMatch[1]);
    const sub = kbMatch[2] ?? '';

    if (method === 'DELETE' && !sub) {
      assertManageAccess(ctx);
      const deleted = orchestrator.kbEngine.deleteKnowledgeBase(kbId);
      orchestrator.persistFrameworkAssets();
      sendJson(res, 200, { ok: true, data: { deleted, kbId } });
      return true;
    }

    if (method === 'POST' && sub === 'documents') {
      assertManageAccess(ctx);
      const resIngest = orchestrator.kbEngine.ingestDocument({
        kbId,
        documentId: body.documentId ? String(body.documentId) : undefined,
        title: String(body.title ?? '未命名知识文档'),
        content: String(body.content ?? ''),
        tags: Array.isArray(body.tags) ? body.tags.map(String) : undefined,
      });
      orchestrator.persistFrameworkAssets();
      sendJson(res, 200, {
        ok: true,
        data: {
          documentId: resIngest.documentId,
          chunkCount: resIngest.chunksCreated.length,
          knowledgeBase: orchestrator.kbEngine.getKnowledgeBase(kbId),
        },
      });
      return true;
    }

    const delDocMatch = sub.match(/^documents\/([^/]+)$/);
    if (method === 'DELETE' && delDocMatch) {
      assertManageAccess(ctx);
      const removed = orchestrator.kbEngine.deleteDocument(
        kbId,
        decodeURIComponent(delDocMatch[1]),
      );
      orchestrator.persistFrameworkAssets();
      sendJson(res, 200, { ok: true, data: { removedChunks: removed } });
      return true;
    }

    if (method === 'POST' && sub === 'search') {
      assertReadAccess(ctx);
      const hits = await orchestrator.kbEngine.search({
        kbIds: [kbId],
        queryText: String(body.queryText ?? ''),
        topK: body.topK !== undefined ? Number(body.topK) : 5,
      });
      sendJson(res, 200, { ok: true, data: { hits } });
      return true;
    }
  }

  // =========================
  // 3. 渐进式 Skill 管理
  // =========================
  if (method === 'GET' && pathname === '/api/skills') {
    assertReadAccess(ctx);
    sendJson(res, 200, { ok: true, data: { skills: orchestrator.skillRegistry.listSkills() } });
    return true;
  }

  if (method === 'POST' && pathname === '/api/skills') {
    assertManageAccess(ctx);
    const skill = orchestrator.skillRegistry.upsertSkill({
      skillId: String(body.skillId ?? `skill_${Date.now().toString(36)}`),
      name: String(body.name ?? ''),
      summary: String(body.summary ?? body.name ?? ''),
      loadMode: body.loadMode === 'ALWAYS' ? 'ALWAYS' : 'ON_DEMAND',
      triggerHints: Array.isArray(body.triggerHints) ? body.triggerHints.map(String) : [],
      instructionMarkdown: String(body.instructionMarkdown ?? ''),
      acceptanceChecklist: Array.isArray(body.acceptanceChecklist)
        ? body.acceptanceChecklist.map(String)
        : [],
      requiredMcpTools: Array.isArray(body.requiredMcpTools)
        ? body.requiredMcpTools.map(String)
        : undefined,
      version: body.version ? String(body.version) : undefined,
    });
    orchestrator.persistFrameworkAssets();
    sendJson(res, 200, { ok: true, data: { skill } });
    return true;
  }

  const skillDelMatch = pathname.match(/^\/api\/skills\/([^/]+)$/);
  if (method === 'DELETE' && skillDelMatch) {
    assertManageAccess(ctx);
    const deleted = orchestrator.skillRegistry.deleteSkill(decodeURIComponent(skillDelMatch[1]));
    orchestrator.persistFrameworkAssets();
    sendJson(res, 200, { ok: true, data: { deleted } });
    return true;
  }

  // =========================
  // 4. 工作流蓝图自定义与模块化装配
  // =========================
  if (method === 'GET' && pathname === '/api/workflows') {
    assertReadAccess(ctx);
    sendJson(res, 200, {
      ok: true,
      data: { blueprints: orchestrator.blueprintStore.listBlueprints() },
    });
    return true;
  }

  if (method === 'POST' && pathname === '/api/workflows') {
    assertManageAccess(ctx);
    const now = new Date().toISOString();
    const bpInput = body as unknown as Partial<WorkflowBlueprint>;
    const blueprint: WorkflowBlueprint = {
      blueprintId: String(bpInput.blueprintId ?? '').trim() || `wf_${Date.now().toString(36)}`,
      name: String(bpInput.name ?? '').trim(),
      description: String(bpInput.description ?? '').trim(),
      version: Number(bpInput.version ?? 1),
      status: bpInput.status === 'READY' ? 'READY' : 'DRAFT',
      guardrails: (() => {
        const rawGuardrails: Partial<WorkflowBlueprint['guardrails']> = bpInput.guardrails ?? {};
        const parsedLimit = Number(rawGuardrails.tokenBudgetLimit);
        const normalizedLimit =
          rawGuardrails.tokenBudgetLimit === undefined || !Number.isFinite(parsedLimit)
            ? resolveDefaultTokenBudgetLimit(DEFAULT_WORKFLOW_TOKEN_BUDGET)
            : parsedLimit <= 0
              ? 0
              : Math.max(1000, Math.floor(parsedLimit));
        const rawRetries = Number(rawGuardrails.maxExecutionRetries);
        const normalizedRetries =
          rawGuardrails.maxExecutionRetries === undefined || !Number.isFinite(rawRetries)
            ? 1
            : Math.max(0, Math.min(3, Math.floor(rawRetries)));
        return {
          maxNegotiationTurns: Number(rawGuardrails.maxNegotiationTurns ?? 3),
          maxExecutionRetries: normalizedRetries,
          tokenBudgetLimit: normalizedLimit,
          enableSemanticCache: rawGuardrails.enableSemanticCache ?? true,
          enableFalseConsensusDiffGuard: rawGuardrails.enableFalseConsensusDiffGuard ?? true,
          highRiskScoreThreshold: Number(rawGuardrails.highRiskScoreThreshold ?? 60),
        };
      })(),
      nodes: Array.isArray(bpInput.nodes) ? bpInput.nodes : [],
      edges: Array.isArray(bpInput.edges) ? bpInput.edges : [],
      createdAtIso: bpInput.createdAtIso ?? now,
      updatedAtIso: now,
    };
    const knownAgentIds = new Set(
      orchestrator.agentConfigStore.listProfiles().map((p) => p.agentId),
    );
    const saved = orchestrator.blueprintStore.upsertBlueprint(blueprint, knownAgentIds);
    orchestrator.persistFrameworkAssets();
    sendJson(res, 200, { ok: true, data: { blueprint: saved } });
    return true;
  }

  const wfMatch = pathname.match(/^\/api\/workflows\/([^/]+)(?:\/(.+))?$/);
  if (wfMatch) {
    const blueprintId = decodeURIComponent(wfMatch[1]);
    const sub = wfMatch[2] ?? '';

    if (method === 'DELETE' && !sub) {
      assertManageAccess(ctx);
      const deleted = orchestrator.blueprintStore.deleteBlueprint(blueprintId);
      orchestrator.persistFrameworkAssets();
      sendJson(res, 200, { ok: true, data: { deleted, blueprintId } });
      return true;
    }

    if ((method === 'PUT' || method === 'POST') && sub === 'bindings') {
      assertManageAccess(ctx);
      const slotBindings = (body.slotBindings as Record<string, string | null> | undefined) ?? {};
      const knownAgentIds = new Set(
        orchestrator.agentConfigStore.listProfiles().map((p) => p.agentId),
      );
      const updated = orchestrator.blueprintStore.bindSlots(
        { blueprintId, slotBindings },
        knownAgentIds,
      );
      orchestrator.persistFrameworkAssets();
      sendJson(res, 200, { ok: true, data: { blueprint: updated } });
      return true;
    }

    if (method === 'POST' && sub === 'validate') {
      assertReadAccess(ctx);
      const knownAgentIds = new Set(
        orchestrator.agentConfigStore.listProfiles().map((p) => p.agentId),
      );
      const result = orchestrator.blueprintStore.validateBlueprint(blueprintId, {
        requireFullyBound: Boolean(body.requireFullyBound),
        knownAgentIds,
      });
      sendJson(res, 200, { ok: true, data: result });
      return true;
    }

    if (method === 'POST' && sub === 'start') {
      const user =
        process.env.AUTH_DISABLED === 'true'
          ? orchestrator.rbacService.getUserOrDefault(ctx.actorUserId)
          : orchestrator.rbacService.assertHasPermission(
              ctx.actorUserId,
              SystemPermissionCode.CREATE_PROPOSAL,
            );
      const rawReqs = (body.requirements as Record<string, string> | undefined) ?? {};
      const cleanReqs: Record<string, string> = {};
      for (const [k, v] of Object.entries(rawReqs)) {
        if (k.trim() && String(v).trim()) {
          cleanReqs[k.trim()] = String(v).trim();
        }
      }
      if (Object.keys(cleanReqs).length === 0) {
        cleanReqs.REQ_MAIN = String(body.summary ?? body.title ?? '完成自定义工作流核心任务');
      }
      const proposal = new ProjectProposalContract({
        proposalId: `PROP-WF-${Date.now()}`,
        title: String(body.title ?? '自定义工作流任务').trim(),
        summary: String(body.summary ?? body.title ?? '自定义工作流任务').trim(),
        requirements: cleanReqs,
        involvesDatabaseMigration: Boolean(body.involvesDatabaseMigration),
        involvesPermissionOrPayment: Boolean(body.involvesPermissionOrPayment),
      });
      const baseInitiator = `${user.displayName} (${user.jobTitle})`;
      const attributedInitiator = ctx.impersonatedByLabel
        ? `${baseInitiator} (via ${ctx.impersonatedByLabel})`
        : baseInitiator;

      const requestedTeamId = typeof body.teamId === 'string' ? body.teamId.trim() : undefined;
      const requestedTeamName =
        typeof body.teamName === 'string' ? body.teamName.trim() : undefined;
      const teamId = user.isProjectAdmin() ? (requestedTeamId ?? user.teamId) : user.teamId;
      const teamName = user.isProjectAdmin() ? (requestedTeamName ?? user.teamName) : user.teamName;

      const runState = await orchestrator.startBlueprintWorkflow({
        blueprintId,
        proposal,
        initiatorActor: attributedInitiator,
        initiatorUserId: user.userId,
        teamId,
        teamName,
      });
      ctx.onRunStarted(runState.runId);
      const state = orchestrator.buildWorkbenchDashboardState(runState.runId, ctx.actorUserId);
      ctx.broadcastState(runState.runId);
      sendJson(res, 200, { ok: true, data: state });
      return true;
    }
  }

  return false;
}
