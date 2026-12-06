/**
 * @file recommended-squads-and-workspace.spec.ts
 * @description 验证系统推荐协同小组（PM→PD→Engineer→QA）、设计原型/Coding Harness 自动挂载隔离性、
 * 以及工作台在线代码编辑、分支 Diff 对比与零依赖 ZIP 一键打包导出全流程。
 */

import * as assert from 'node:assert/strict';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';

import { AgentConfigStore } from '../src/agents/config/AgentConfigStore.ts';
import { AgentPluginRegistry } from '../src/agents/plugins/AgentPluginRegistry.ts';
import { SkillRegistry } from '../src/agents/skills/SkillRegistry.ts';
import { WorkflowBlueprintStore } from '../src/engine/WorkflowBlueprintStore.ts';
import { WorkbenchHttpServer } from '../src/server/WorkbenchServer.ts';
import { WorkbenchApiClient } from '../src/ui/client/WorkbenchApiClient.ts';

describe('系统推荐协同小组与交互式交付工作区验证套件', () => {
  it('1. 应内置交互原型设计插件与标准 4 角色软件开发蓝图，且保持非工程角色零代码插件污染', () => {
    const skillRegistry = new SkillRegistry({ seedBuiltins: true });
    assert.ok(skillRegistry.getSkill('skill_ui_prototype_harness'));

    const pluginRegistry = new AgentPluginRegistry({ seedBuiltins: true });
    const manifests = pluginRegistry.listManifests();
    const designPlugin = manifests.find((m) => m.pluginId === 'plugin_design_prototype');
    const codingPlugin = manifests.find((m) => m.pluginId === 'plugin_coding_harness');

    assert.ok(designPlugin);
    assert.equal(designPlugin.category, 'design');
    assert.deepEqual(designPlugin.requiredVerificationTools, []);
    assert.ok(designPlugin.recommendedCapabilities?.includes('html_preview'));
    assert.ok(designPlugin.recommendedCapabilities?.includes('code_editor'));
    assert.ok(!designPlugin.providedToolNames.includes('run_all_sandbox_tests'));

    assert.ok(codingPlugin);
    assert.ok(codingPlugin.recommendedCapabilities?.includes('sandbox_test_runner'));
    assert.ok(codingPlugin.recommendedCapabilities?.includes('zip_export'));

    const agentStore = new AgentConfigStore({ seedBuiltins: true });
    agentStore.seedGeneralPurposePresets();
    const blueprintStore = new WorkflowBlueprintStore({ agentStore });
    blueprintStore.seedGeneralPurposeBlueprints(agentStore);

    const softwareBp = blueprintStore.getBlueprint('software_dev_squad_v1');
    assert.ok(softwareBp);
    assert.equal(softwareBp.status, 'READY');
    assert.equal(softwareBp.nodes.length, 4);
    assert.deepEqual(
      softwareBp.nodes.map((n) => n.boundAgentId),
      ['agent_pm', 'agent_pd', 'agent_engineer', 'agent_qa'],
    );
    assert.ok(
      softwareBp.edges.some(
        (e) =>
          e.kind === 'LOOP_BACK' &&
          e.fromNodeId === 'NODE_DEV_QA' &&
          e.toNodeId === 'NODE_DEV_ENGINEER' &&
          e.maxLoops === 1,
      ),
    );
  });

  it('2. REST API 应支持推荐小组查询、一键装配插件、在线编辑保存跑测、分支 Diff 与 ZIP 打包下载', async () => {
    const prevAuthDisabled = process.env.AUTH_DISABLED;
    const prevLiveHttp = process.env.LITELLM_ENABLE_LIVE_HTTP;
    process.env.AUTH_DISABLED = 'true';
    process.env.LITELLM_ENABLE_LIVE_HTTP = 'false';

    const tempPersistDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentic-squad-db-'));
    const tempSandboxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentic-squad-sb-'));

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
      const baseUrl = `http://127.0.0.1:${addr.port}`;
      const api = new WorkbenchApiClient({ baseUrl });

      // 1) 获取系统推荐协同小组清单
      const squads = await api.listRecommendedSquads();
      assert.equal(squads.length, 3);
      const devSquad = squads.find((s) => s.squadId === 'squad_software_dev');
      const generalSquad = squads.find((s) => s.squadId === 'squad_general_project');
      assert.ok(devSquad);
      assert.ok(generalSquad);
      assert.ok(devSquad.recommendedHarnessPlugins.includes('plugin_design_prototype'));
      assert.ok(devSquad.recommendedHarnessPlugins.includes('plugin_coding_harness'));
      assert.equal(generalSquad.recommendedHarnessPlugins.length, 0);

      // 2) 一键启用软件开发小组：PD 应自动挂载 plugin_design_prototype
      const appliedDev = await api.applyRecommendedSquad('squad_software_dev', {
        enableRecommendedPlugins: true,
      });
      assert.equal(appliedDev.blueprint.blueprintId, 'software_dev_squad_v1');

      const { agents: afterDevAgents } = await api.listAgents();
      const pdAfter = afterDevAgents.find((a) => a.agentId === 'agent_pd');
      const engAfter = afterDevAgents.find((a) => a.agentId === 'agent_engineer');
      const pmAfter = afterDevAgents.find((a) => a.agentId === 'agent_pm');
      assert.ok(pdAfter?.pluginIds?.includes('plugin_design_prototype'));
      assert.ok(engAfter?.pluginIds?.includes('plugin_coding_harness'));
      assert.equal(pmAfter?.pluginIds?.length ?? 0, 0);

      // 3) 一键启用通用内容策划小组 & 研究决策小组：绝不能污染 Coding 或 Design 插件
      const appliedGen = await api.applyRecommendedSquad('squad_general_project', {
        enableRecommendedPlugins: true,
      });
      assert.equal(appliedGen.blueprint.blueprintId, 'general_project_delivery');

      const appliedResearch = await api.applyRecommendedSquad('squad_research_decision', {
        enableRecommendedPlugins: true,
      });
      assert.equal(appliedResearch.blueprint.blueprintId, 'research_and_decision');
      const { agents: afterGenAgents } = await api.listAgents();
      const creatorAfter = afterGenAgents.find((a) => a.agentId === 'agent_general_creator');
      const researcherAfter = afterGenAgents.find((a) => a.agentId === 'agent_general_researcher');
      assert.ok(creatorAfter?.pluginIds?.includes('plugin_workspace_artifacts'));
      assert.ok(!creatorAfter?.pluginIds?.includes('plugin_coding_harness'));
      assert.ok(!creatorAfter?.pluginIds?.includes('plugin_design_prototype'));
      assert.equal(researcherAfter?.pluginIds?.length ?? 0, 0);

      // 4) 获取当前运行态，并通过在线编辑器写入交互原型 HTML + 源码 + 单测并重跑验证
      const dash = await api.fetchDashboardState();
      assert.ok(dash.run);
      const runId = dash.run.runId;

      const htmlProto = [
        '<!doctype html>',
        '<html lang="zh-CN">',
        '<head><meta charset="utf-8"><title>协同原型预览</title></head>',
        '<body><main><h1>在线待办协同应用</h1><p id="status">READY</p></main></body>',
        '</html>',
      ].join('\n');

      const saveHtmlRes = await api.saveSandboxFileContent({
        runId,
        relativePath: 'prototype/index.html',
        content: htmlProto,
        runTests: false,
      });
      assert.equal(saveHtmlRes.saved.relativePath, 'prototype/index.html');

      await api.saveSandboxFileContent({
        runId,
        relativePath: 'src/todo.mjs',
        content: 'export function addNumbers(a, b) { return a + b; }\n',
        runTests: false,
      });

      const saveAndTestRes = await api.saveSandboxFileContent({
        runId,
        relativePath: 'tests/todo.spec.mjs',
        content: [
          "import test from 'node:test';",
          "import assert from 'node:assert/strict';",
          "import { addNumbers } from '../src/todo.mjs';",
          "test('addNumbers 计算正确', () => { assert.equal(addNumbers(2, 3), 5); });",
          '',
        ].join('\n'),
        runTests: true,
      });
      assert.ok(saveAndTestRes.verification);
      assert.ok(saveAndTestRes.verification.passedTestCases >= 1);
      assert.equal(saveAndTestRes.verification.failedTestCases, 0);

      // 5) 路径穿越写入与非法 verdict 签核字符串均必须被 HTTP 400 拒绝
      await assert.rejects(
        () =>
          api.saveSandboxFileContent({
            runId,
            relativePath: '../../evil.txt',
            content: 'hacked',
          }),
        /越界|非法|reject|400/i,
      );

      await assert.rejects(
        () =>
          api.submitGateDecision(
            dash.run!.snapshots[0]?.snapshotId ?? 'SNAP-TEST',
            'APPROVED',
            'misspelled verdict should return 400 instead of triggering rollback',
            runId,
          ),
        (err: unknown) =>
          err instanceof Error &&
          (err as { statusCode?: number }).statusCode === 400 &&
          /无效的签核决定/.test(err.message),
      );

      // 6) 查询分支 Diff 并验证新增文件与修改内容可见
      const diffRes = await api.fetchSandboxBranchDiff({ runId });
      assert.ok(diffRes.diff.totalFilesChanged >= 3);
      assert.ok(diffRes.diff.files.some((f) => f.filePath === 'prototype/index.html'));
      assert.ok(diffRes.diff.files.some((f) => f.filePath === 'src/todo.mjs'));

      // 7) 打包下载 ZIP：校验 PKZIP 魔数与文件清单条目存在
      const zipPkg = await api.downloadSandboxWorkspaceZip(runId);
      assert.ok(zipPkg.filename.endsWith('.zip'));
      assert.ok(zipPkg.bytes.length > 100);
      assert.equal(zipPkg.bytes[0], 0x50); // 'P'
      assert.equal(zipPkg.bytes[1], 0x4b); // 'K'
      assert.equal(zipPkg.bytes[2], 0x03);
      assert.equal(zipPkg.bytes[3], 0x04);
      const rawLatin = Buffer.from(zipPkg.bytes).toString('utf8');
      assert.ok(rawLatin.includes('prototype/index.html'));
      assert.ok(rawLatin.includes('src/todo.mjs'));
    } finally {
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
      await new Promise<void>((resolve) => server.close(() => resolve()));
      fs.rmSync(tempPersistDir, { recursive: true, force: true });
      fs.rmSync(tempSandboxDir, { recursive: true, force: true });
    }
  });
});
