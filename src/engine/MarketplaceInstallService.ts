/**
 * @file MarketplaceInstallService.ts
 * @description 把市集条目安装成独立的 Agent 副本与小队配置。
 * 安装与改绑只动副本和克隆蓝图，不修改内置 Agent 的 pluginIds。
 */

import { randomBytes } from 'node:crypto';

import type { AgentConfigStore } from '../agents/config/AgentConfigStore.ts';
import type { AgentPluginRegistry } from '../agents/plugins/AgentPluginRegistry.ts';
import { createDefaultAgentProfile, type AgentProfile } from '../domain/agentProfile.ts';
import { isProjectScopedAgentId } from '../domain/project.ts';
import {
  getMarketplaceAgentListing,
  getMarketplaceSquadListing,
  type MarketplaceAgentListing,
} from '../domain/marketplaceCatalog.ts';
import type { TeamConfig, TeamSlotBinding } from '../domain/teamConfig.ts';
import type { WorkflowBlueprint } from '../domain/workflowBlueprint.ts';
import type { TeamConfigStore } from './TeamConfigStore.ts';
import type { WorkflowBlueprintStore } from './WorkflowBlueprintStore.ts';

export interface MarketplaceInstallDeps {
  readonly agentConfigStore: AgentConfigStore;
  readonly blueprintStore: WorkflowBlueprintStore;
  readonly teamConfigStore: TeamConfigStore;
  readonly pluginRegistry: AgentPluginRegistry;
}

export interface InstalledSquadResult {
  readonly team: TeamConfig;
  readonly blueprint: WorkflowBlueprint;
  readonly agents: ReadonlyArray<AgentProfile>;
}

function shortToken(): string {
  return randomBytes(3).toString('hex');
}

export class MarketplaceInstallService {
  private readonly deps: MarketplaceInstallDeps;

  public constructor(deps: MarketplaceInstallDeps) {
    this.deps = deps;
  }

  public installAgent(listingId: string): AgentProfile {
    const listing = getMarketplaceAgentListing(listingId);
    if (!listing) {
      throw new Error(`未找到市集 Agent 条目: ${listingId}`);
    }
    return this.cloneAgentFromListing(listing);
  }

  public installSquad(
    listingId: string,
    options?: {
      readonly name?: string;
      readonly slotListingIds?: Readonly<Record<string, string>>;
      readonly requireExplicitSlots?: boolean;
    },
  ): InstalledSquadResult {
    const listing = getMarketplaceSquadListing(listingId);
    if (!listing) {
      throw new Error(`未找到市集小队条目: ${listingId}`);
    }
    const source = this.deps.blueprintStore.getBlueprint(listing.blueprintId);
    if (!source) {
      throw new Error(`小队条目关联蓝图不存在: ${listing.blueprintId}`);
    }
    const teamName = options?.name?.trim() || listing.name;
    if (!teamName) {
      throw new Error('小队名称不能为空');
    }
    if (options?.requireExplicitSlots) {
      for (const role of listing.roles) {
        if (!options.slotListingIds?.[role.slotId]) {
          throw new Error(`还没为「${role.slotName}」选好 Agent`);
        }
      }
    }

    const installedAgents: AgentProfile[] = [];
    const slots: TeamSlotBinding[] = [];
    const agentIdBySlot = new Map<string, string>();

    for (const role of listing.roles) {
      const chosenListingId = options?.slotListingIds?.[role.slotId] ?? role.agentListingId;
      const agentListing = getMarketplaceAgentListing(chosenListingId);
      if (!agentListing) {
        throw new Error(`小队角色引用了未知 Agent 条目: ${chosenListingId}`);
      }
      const existing = this.findInstalledAgent(agentListing.listingId);
      const agent = existing ?? this.cloneAgentFromListing(agentListing);
      installedAgents.push(agent);
      slots.push({
        slotId: role.slotId,
        slotName: role.slotName,
        agentId: agent.agentId,
      });
      agentIdBySlot.set(role.slotId, agent.agentId);
    }

    const token = shortToken();
    const blueprintId = `bp_coding_${token}`;
    const cloned: WorkflowBlueprint = {
      ...source,
      blueprintId,
      name: source.name,
      description: source.description,
      version: 1,
      status: 'READY',
      isBuiltinTemplate: false,
      nodes: source.nodes.map((node) => ({
        ...node,
        boundAgentId: agentIdBySlot.get(node.nodeId) ?? node.boundAgentId,
      })),
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    };
    const savedBlueprint = this.deps.blueprintStore.upsertBlueprint(cloned, this.knownAgentIds());
    const team = this.deps.teamConfigStore.upsertTeam({
      teamId: `team_coding_${token}`,
      name: teamName,
      description: listing.description,
      sourceListingId: listing.listingId,
      blueprintId: savedBlueprint.blueprintId,
      slots,
      createdAtIso: new Date().toISOString(),
      updatedAtIso: new Date().toISOString(),
    });
    return { team, blueprint: savedBlueprint, agents: installedAgents };
  }

  public composeTeam(params: {
    name: string;
    slots: ReadonlyArray<{ slotId: string; listingId: string }>;
  }): InstalledSquadResult {
    const slotListingIds: Record<string, string> = {};
    for (const slot of params.slots) {
      const slotId = slot.slotId.trim();
      const listingId = slot.listingId.trim();
      if (!slotId || !listingId) {
        continue;
      }
      slotListingIds[slotId] = listingId;
    }
    return this.installSquad('listing_squad_coding', {
      name: params.name,
      slotListingIds,
      requireExplicitSlots: true,
    });
  }

  public updateTeam(
    teamId: string,
    patch: {
      name?: string;
      slots?: ReadonlyArray<{ slotId: string; agentId: string }>;
    },
  ): TeamConfig {
    const existing = this.deps.teamConfigStore.getTeam(teamId);
    if (!existing) {
      throw new Error(`未找到已安装小队: ${teamId}`);
    }
    const blueprint = this.deps.blueprintStore.getBlueprint(existing.blueprintId);
    if (!blueprint) {
      throw new Error(`小队关联蓝图不存在: ${existing.blueprintId}`);
    }

    const nextName = patch.name !== undefined ? patch.name.trim() : existing.name;
    if (!nextName) {
      throw new Error('小队名称不能为空');
    }

    const nextSlots = existing.slots.map((slot) => {
      const override = patch.slots?.find((item) => item.slotId === slot.slotId);
      if (!override) {
        return slot;
      }
      const agentId = override.agentId.trim();
      if (!this.deps.agentConfigStore.getProfile(agentId)) {
        throw new Error(`槽位 [${slot.slotId}] 绑定的 Agent 不存在: ${agentId}`);
      }
      return { ...slot, agentId };
    });

    const rebound: WorkflowBlueprint = {
      ...blueprint,
      nodes: blueprint.nodes.map((node) => {
        const slot = nextSlots.find((item) => item.slotId === node.nodeId);
        return slot ? { ...node, boundAgentId: slot.agentId } : node;
      }),
    };
    this.deps.blueprintStore.upsertBlueprint(rebound, this.knownAgentIds());

    return this.deps.teamConfigStore.upsertTeam({
      ...existing,
      name: nextName,
      slots: nextSlots,
      updatedAtIso: new Date().toISOString(),
    });
  }

  public deleteTeam(teamId: string): void {
    const existing = this.deps.teamConfigStore.getTeam(teamId);
    if (!existing) {
      throw new Error(`未找到已安装小队: ${teamId}`);
    }
    const blueprint = this.deps.blueprintStore.getBlueprint(existing.blueprintId);
    if (blueprint && !blueprint.isBuiltinTemplate) {
      this.deps.blueprintStore.deleteBlueprint(existing.blueprintId);
    }
    this.deps.teamConfigStore.deleteTeam(teamId);
  }

  private findInstalledAgent(listingId: string): AgentProfile | undefined {
    return this.deps.agentConfigStore
      .listProfiles()
      .find(
        (profile) =>
          profile.sourceListingId === listingId && !isProjectScopedAgentId(profile.agentId),
      );
  }

  private cloneAgentFromListing(listing: MarketplaceAgentListing): AgentProfile {
    const template = this.deps.agentConfigStore.getProfile(listing.templateAgentId);
    if (!template) {
      throw new Error(`市集条目模板 Agent 不存在: ${listing.templateAgentId}`);
    }
    for (const pluginId of listing.pluginIds) {
      if (!this.deps.pluginRegistry.getPlugin(pluginId)) {
        throw new Error(`市集条目引用了未注册插件: ${pluginId}`);
      }
    }
    const agentId = `${listing.templateAgentId}_${shortToken()}`;
    return this.deps.agentConfigStore.upsertProfile(
      createDefaultAgentProfile({
        agentId,
        name: template.name,
        description: template.description,
        personaSystemPrompt: template.personaSystemPrompt,
        primaryTier: template.modelPolicy.primaryTier,
        avatar: template.avatar,
        status: 'READY',
        isBuiltinPreset: false,
        legacyRoleCode: template.legacyRoleCode,
        sourceListingId: listing.listingId,
        knowledgeBaseIds: template.knowledgeBaseIds,
        skillIds: template.skillIds,
        mcpServers: [...template.mcpServers],
        pluginIds: [...listing.pluginIds],
        defaultOutputSchema: template.defaultOutputSchema,
        evalCases: [...template.evalCases],
        capabilities: template.capabilities ? [...template.capabilities] : undefined,
        runtime: template.runtime,
      }),
    );
  }

  private knownAgentIds(): ReadonlySet<string> {
    return new Set(this.deps.agentConfigStore.listProfiles().map((profile) => profile.agentId));
  }
}
