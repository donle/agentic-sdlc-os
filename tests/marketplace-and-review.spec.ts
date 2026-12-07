/**
 * @file marketplace-and-review.spec.ts
 * @description 配置市集安装隔离、小队槽位改绑，以及审核页按插件指向该次运行的代码/原型文件。
 */

import * as assert from 'node:assert/strict';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';

import { AgentConfigStore } from '../src/agents/config/AgentConfigStore.ts';
import { AgentPluginRegistry } from '../src/agents/plugins/AgentPluginRegistry.ts';
import { MarketplaceInstallService } from '../src/engine/MarketplaceInstallService.ts';
import { TeamConfigStore } from '../src/engine/TeamConfigStore.ts';
import { WorkflowBlueprintStore } from '../src/engine/WorkflowBlueprintStore.ts';
import { WorkbenchHttpServer } from '../src/server/WorkbenchServer.ts';
import {
  resolvePrototypeFileRequest,
  resolveStageReviewSurfaces,
  reviewTabIds,
} from '../src/ui/client/lib/reviewSurfaces.ts';
import { WorkbenchApiClient } from '../src/ui/client/WorkbenchApiClient.ts';

const PLUGINS = [
  {
    pluginId: 'plugin_coding_harness',
    recommendedCapabilities: ['code_editor', 'html_preview', 'sandbox_test_runner'],
  },
  {
    pluginId: 'plugin_design_prototype',
    recommendedCapabilities: ['code_editor', 'html_preview', 'zip_export'],
  },
];

describe('配置市集与代码/原型审核', () => {
  it('安装 Coding Agent 得到带 harness 的副本，且不改内置工程师', () => {
    const agentConfigStore = new AgentConfigStore({ seedBuiltins: true });
    const before = agentConfigStore.getProfile('agent_engineer');
    assert.ok(before);
    const beforePlugins = [...(before.pluginIds ?? [])];

    const service = new MarketplaceInstallService({
      agentConfigStore,
      blueprintStore: new WorkflowBlueprintStore({ agentStore: agentConfigStore }),
      teamConfigStore: new TeamConfigStore(),
      pluginRegistry: new AgentPluginRegistry({ seedBuiltins: true }),
    });
    const installed = service.installAgent('listing_agent_coding');

    assert.notEqual(installed.agentId, 'agent_engineer');
    assert.equal(installed.sourceListingId, 'listing_agent_coding');
    assert.equal(installed.isBuiltinPreset, false);
    assert.deepEqual(installed.pluginIds, ['plugin_coding_harness']);
    assert.deepEqual(agentConfigStore.getProfile('agent_engineer')?.pluginIds, beforePlugins);
  });

  it('安装 Coding 小队时各角色只带自己的插件，改绑槽位不改另一份 Agent', () => {
    const agentConfigStore = new AgentConfigStore({ seedBuiltins: true });
    agentConfigStore.seedGeneralPurposePresets();
    const blueprintStore = new WorkflowBlueprintStore({ agentStore: agentConfigStore });
    blueprintStore.seedGeneralPurposeBlueprints(agentConfigStore);
    const service = new MarketplaceInstallService({
      agentConfigStore,
      blueprintStore,
      teamConfigStore: new TeamConfigStore(),
      pluginRegistry: new AgentPluginRegistry({ seedBuiltins: true }),
    });

    const pdBefore = [...(agentConfigStore.getProfile('agent_pd')?.pluginIds ?? [])];
    const installed = service.installSquad('listing_squad_coding');

    assert.equal(installed.team.sourceListingId, 'listing_squad_coding');
    assert.notEqual(installed.blueprint.blueprintId, 'software_dev_squad_v1');
    assert.equal(installed.blueprint.isBuiltinTemplate, false);

    const bySlot = new Map(installed.team.slots.map((slot) => [slot.slotId, slot.agentId]));
    const pm = agentConfigStore.getProfile(bySlot.get('NODE_DEV_PM') ?? '');
    const pd = agentConfigStore.getProfile(bySlot.get('NODE_DEV_PD') ?? '');
    const engineer = agentConfigStore.getProfile(bySlot.get('NODE_DEV_ENGINEER') ?? '');
    assert.ok(pm && pd && engineer);
    assert.deepEqual(pm.pluginIds ?? [], []);
    assert.deepEqual(pd.pluginIds, ['plugin_design_prototype']);
    assert.deepEqual(engineer.pluginIds, ['plugin_coding_harness']);
    assert.equal(pm.pluginIds?.includes('plugin_coding_harness') ?? false, false);
    assert.deepEqual(agentConfigStore.getProfile('agent_pd')?.pluginIds ?? [], pdBefore);
    assert.deepEqual(
      blueprintStore.getBlueprint('software_dev_squad_v1')?.nodes.map((node) => node.boundAgentId),
      ['agent_pm', 'agent_pd', 'agent_engineer', 'agent_qa'],
    );

    const second = service.installAgent('listing_agent_coding');
    const engineerPluginsBefore = [...(engineer.pluginIds ?? [])];
    const updated = service.updateTeam(installed.team.teamId, {
      name: '我的开发小队',
      slots: [{ slotId: 'NODE_DEV_ENGINEER', agentId: second.agentId }],
    });
    assert.equal(updated.name, '我的开发小队');
    assert.equal(
      updated.slots.find((slot) => slot.slotId === 'NODE_DEV_ENGINEER')?.agentId,
      second.agentId,
    );
    assert.equal(
      blueprintStore
        .getBlueprint(installed.blueprint.blueprintId)
        ?.nodes.find((node) => node.nodeId === 'NODE_DEV_ENGINEER')?.boundAgentId,
      second.agentId,
    );
    assert.deepEqual(
      agentConfigStore.getProfile(engineer.agentId)?.pluginIds,
      engineerPluginsBefore,
    );
    assert.deepEqual(second.pluginIds, ['plugin_coding_harness']);
  });

  it('Coding 插件打开代码页签，设计插件的原型页请求该次运行的 HTML', () => {
    const codingTabs = reviewTabIds(
      resolveStageReviewSurfaces({
        stageId: 'NODE_DEV_ENGINEER',
        blueprint: {
          nodes: [{ nodeId: 'NODE_DEV_ENGINEER', boundAgentId: 'agent_engineer_copy' }],
        },
        agents: [
          {
            agentId: 'agent_engineer_copy',
            pluginIds: ['plugin_coding_harness'],
          },
        ],
        plugins: PLUGINS,
      }),
    );
    assert.ok(codingTabs.includes('code'));

    const prototypeTabs = reviewTabIds(
      resolveStageReviewSurfaces({
        stageId: 'NODE_DEV_PD',
        blueprint: {
          nodes: [{ nodeId: 'NODE_DEV_PD', boundAgentId: 'agent_pd_copy' }],
        },
        agents: [
          {
            agentId: 'agent_pd_copy',
            pluginIds: ['plugin_design_prototype'],
          },
        ],
        plugins: PLUGINS,
      }),
    );
    assert.ok(prototypeTabs.includes('prototype'));

    const legacyPd = reviewTabIds(
      resolveStageReviewSurfaces({
        stageId: 'STAGE_2_PD',
        agents: [
          {
            agentId: 'agent_pd',
            isBuiltinPreset: true,
            legacyRoleCode: 'PD_AGENT',
            pluginIds: [],
          },
        ],
        plugins: PLUGINS,
      }),
    );
    assert.deepEqual(legacyPd, []);

    const request = resolvePrototypeFileRequest({
      runId: 'run-review-1',
      branchId: 'branch-main',
      files: [
        { relativePath: 'public/index.html' },
        { relativePath: 'prototype/index.html' },
        { relativePath: 'notes/wireframe.json' },
      ],
    });
    assert.ok(request);
    assert.equal(request.runId, 'run-review-1');
    assert.equal(request.branchId, 'branch-main');
    assert.equal(request.path, 'prototype/index.html');
    assert.equal(request.path.includes('componentMappings'), false);
  });

  it('REST 安装市集条目后，可按 run 列出并读回原型 HTML', async () => {
    const prevAuthDisabled = process.env.AUTH_DISABLED;
    const prevLiveHttp = process.env.LITELLM_ENABLE_LIVE_HTTP;
    process.env.AUTH_DISABLED = 'true';
    process.env.LITELLM_ENABLE_LIVE_HTTP = 'false';

    const tempPersistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentic-market-db-'));
    const tempSandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentic-market-sb-'));
    const workbench = new WorkbenchHttpServer(0, {
      persistenceDir: tempPersistDir,
      sandboxRootDir: tempSandboxDir,
    });
    const server = await workbench.start();
    if (!server.listening) {
      await once(server, 'listening');
    }

    try {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      const api = new WorkbenchApiClient({ baseUrl: `http://127.0.0.1:${addr.port}` });

      const catalogAgents = await api.listMarketplaceAgents();
      const catalogSquads = await api.listMarketplaceSquads();
      assert.ok(catalogAgents.some((item) => item.listingId === 'listing_agent_coding'));
      assert.ok(catalogSquads.some((item) => item.listingId === 'listing_squad_coding'));

      const { agents: before } = await api.listAgents();
      const engineerBefore = before.find((agent) => agent.agentId === 'agent_engineer');
      assert.deepEqual(engineerBefore?.pluginIds, ['plugin_coding_harness']);

      const codingCopy = await api.installMarketplaceAgent('listing_agent_coding');
      assert.equal(codingCopy.sourceListingId, 'listing_agent_coding');
      assert.deepEqual(codingCopy.pluginIds, ['plugin_coding_harness']);

      const installed = await api.installMarketplaceSquad('listing_squad_coding');
      const pdSlot = installed.team.slots.find((slot) => slot.slotId === 'NODE_DEV_PD');
      const pmSlot = installed.team.slots.find((slot) => slot.slotId === 'NODE_DEV_PM');
      assert.ok(pdSlot && pmSlot);
      const pdCopy = installed.agents.find((agent) => agent.agentId === pdSlot.agentId);
      const pmCopy = installed.agents.find((agent) => agent.agentId === pmSlot.agentId);
      assert.deepEqual(pdCopy?.pluginIds, ['plugin_design_prototype']);
      assert.deepEqual(pmCopy?.pluginIds ?? [], []);

      const { agents: after } = await api.listAgents();
      assert.deepEqual(after.find((agent) => agent.agentId === 'agent_engineer')?.pluginIds, [
        'plugin_coding_harness',
      ]);
      assert.equal(
        after
          .find((agent) => agent.agentId === 'agent_pd')
          ?.pluginIds?.includes('plugin_design_prototype') ?? false,
        false,
      );

      const dash = await api.fetchDashboardState();
      assert.ok(dash.run);
      const html = '<!doctype html><html><body><h1>真实原型</h1></body></html>';
      await api.saveSandboxFileContent({
        runId: dash.run.runId,
        branchId: dash.run.activeBranchId,
        relativePath: 'prototype/index.html',
        content: html,
        runTests: false,
      });
      const listed = await api.listSandboxFiles(dash.run.runId, dash.run.activeBranchId);
      const request = resolvePrototypeFileRequest({
        runId: dash.run.runId,
        branchId: dash.run.activeBranchId,
        files: listed.files,
      });
      assert.ok(request);
      assert.equal(request.path, 'prototype/index.html');
      const loaded = await api.fetchSandboxFileContent(
        request.path,
        request.runId,
        request.branchId,
      );
      assert.equal(loaded.content.includes('真实原型'), true);
      assert.equal(loaded.content.includes('componentMappings'), false);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      if (prevAuthDisabled === undefined) {
        delete process.env.AUTH_DISABLED;
      } else {
        process.env.AUTH_DISABLED = prevAuthDisabled;
      }
      if (prevLiveHttp === undefined) {
        delete process.env.LITELLM_ENABLE_LIVE_HTTP;
      } else {
        process.env.LITELLM_ENABLE_LIVE_HTTP = prevLiveHttp;
      }
      fs.rmSync(tempPersistDir, { recursive: true, force: true });
      fs.rmSync(tempSandboxDir, { recursive: true, force: true });
    }
  });
});
