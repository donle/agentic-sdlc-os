/**
 * @file agent-plugin-system.spec.ts
 * @description 验证可插拔角色能力插件架构：
 * 1. 非工程角色（未挂载 plugin_coding_harness）零污染，不注入编程工具/Prompt/交卷钩子；
 * 2. 工程师角色（挂载 plugin_coding_harness）自动获得沙箱读写与全量测试工具、workspaceDir 隔离与交卷停机门禁；
 * 3. 自定义插件动态注册无需改动 BuiltinAgentRuntime；
 * 4. 工作流冻结蓝图 blueprintSnapshot 支持持久化落盘与重启恢复。
 */

import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';

import { AgentExecutionInputContext } from '../src/agents/AbstractWorkerAgent.ts';
import { AgentConfigStore } from '../src/agents/config/AgentConfigStore.ts';
import { ConfigurableWorkerAgent } from '../src/agents/ConfigurableWorkerAgent.ts';
import { LocalSandboxMcpServer } from '../src/agents/mcp/LocalSandboxMcpServer.ts';
import { AgentMcpManager } from '../src/agents/mcp/AgentMcpManager.ts';
import { AgentPluginRegistry } from '../src/agents/plugins/AgentPluginRegistry.ts';
import { HarnessHookPipeline } from '../src/agents/runtime/HarnessHooks.ts';
import type { IAgentRuntime } from '../src/agents/runtime/IAgentRuntime.ts';
import { createDefaultAgentProfile } from '../src/domain/agentProfile.ts';
import { ProjectProposalContract } from '../src/domain/contracts.ts';
import { WorkflowDslLoader } from '../src/engine/WorkflowDslLoader.ts';
import { WorkflowOrchestratorFacade } from '../src/engine/WorkflowOrchestratorFacade.ts';
import { WorkflowEventBus } from '../src/patterns/EventBus.ts';
import { FalseConsensusGuard } from '../src/patterns/FalseConsensusGuard.ts';
import { ModelRouterGateway } from '../src/patterns/ModelRouterGateway.ts';
import { IntentFulfillmentTracker } from '../src/telemetry/IntentFulfillmentTracker.ts';
import { PromptCacheManager } from '../src/telemetry/PromptCacheManager.ts';

describe('可插拔角色能力插件架构与隔离性验证', () => {
  it('未挂载 Coding Harness 插件的非工程角色零污染，挂载插件的工程师角色按需激活完整编程闭环', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentic-plugin-iso-'));
    try {
      const store = new AgentConfigStore({ seedBuiltins: true });
      store.seedGeneralPurposePresets();
      const pluginRegistry = new AgentPluginRegistry({ seedBuiltins: true });
      const mcpManager = new AgentMcpManager();
      mcpManager.registerInProcessServer(
        'mcp_local_sandbox',
        new LocalSandboxMcpServer({ rootDir: tempDir, allowWrite: true, allowTestExec: true }),
      );

      // 1. 非工程角色（调研员林岚）未挂载 plugin_coding_harness -> 完全纯净
      const researcher = store.getProfile('agent_general_researcher');
      assert.ok(researcher);
      const resBundle = pluginRegistry.resolveForProfile(researcher);
      assert.equal(resBundle.activePluginIds.length, 0);
      assert.equal(resBundle.promptAddendum, '');
      assert.equal(resBundle.hooks.length, 0);
      assert.equal(resBundle.effectiveRequiredTools.length, 0);
      const resTools = await mcpManager.discoverToolsForAgent(resBundle.effectiveProfile);
      assert.equal(resTools.tools.length, 0, '未挂载插件的通用角色不应出现任何编码沙箱工具');

      // 2. 工程师角色默认挂载 plugin_coding_harness -> 自动获得写入与全量测试工具及钩子
      const engineer = store.getProfile('agent_engineer');
      assert.ok(engineer);
      const engBundle = pluginRegistry.resolveForProfile(engineer);
      assert.deepEqual(engBundle.activePluginIds, ['plugin_coding_harness']);
      assert.ok(engBundle.promptAddendum.includes('Coding Harness'));
      assert.ok(
        engBundle.effectiveRequiredTools.includes('mcp__mcp_local_sandbox__run_all_sandbox_tests'),
      );
      const engTools = await mcpManager.discoverToolsForAgent(engBundle.effectiveProfile);
      const engToolNames = engTools.tools.map((t) => t.toolName);
      assert.ok(engToolNames.includes('write_file'));
      assert.ok(engToolNames.includes('run_all_sandbox_tests'));

      // 3. 验证 PreToolUse 自动注入任务隔离 workingDir + StopHook 强制要求先写源码并通过测试
      const pipeline = new HarnessHookPipeline();
      const pre = await pipeline.runPreToolUse(
        {
          runId: 'RUN-1',
          nodeId: 'NODE_CODE',
          agentId: engineer.agentId,
          toolName: 'mcp__mcp_local_sandbox__write_file',
          args: { path: 'src/index.mjs', content: 'export const x = 1;' },
          workingDir: 'RUN-1/branch-v1-main',
        },
        engBundle.hooks,
      );
      assert.equal(pre.action, 'ALLOW');
      if (pre.action === 'ALLOW') {
        assert.equal(pre.modifiedArgs?.workspaceDir, 'RUN-1/branch-v1-main');
      }

      const stopFail = await pipeline.runStopHooks(
        {
          runId: 'RUN-1',
          nodeId: 'NODE_CODE',
          agentId: engineer.agentId,
          candidateContent: '{}',
          planSteps: [],
          toolsInvoked: [],
          requiredTools: engBundle.effectiveRequiredTools,
          toolOutputs: [],
        },
        engBundle.hooks,
      );
      assert.equal(stopFail.allowStop, false);
      assert.ok(stopFail.rejectionReasons.some((r) => r.includes('write_file')));

      // 真实通过 mcp_local_sandbox 写入代码与测试并跑通 run_all_sandbox_tests
      const writeRes = await mcpManager.callToolForAgent({
        profile: engBundle.effectiveProfile,
        qualifiedName: 'mcp__mcp_local_sandbox__write_file',
        args: {
          workspaceDir: 'RUN-1/branch-v1-main',
          path: 'src/math.mjs',
          content: 'export function add(a, b) { return a + b; }\n',
        },
        scopeKey: 'RUN-1:NODE_CODE',
      });
      assert.equal(writeRes.ok, true);

      const writeTestRes = await mcpManager.callToolForAgent({
        profile: engBundle.effectiveProfile,
        qualifiedName: 'mcp__mcp_local_sandbox__write_file',
        args: {
          workspaceDir: 'RUN-1/branch-v1-main',
          path: 'tests/math.spec.mjs',
          content:
            "import assert from 'node:assert/strict';\nimport test from 'node:test';\nimport { add } from '../src/math.mjs';\ntest('add', () => assert.equal(add(2, 3), 5));\n",
        },
        scopeKey: 'RUN-1:NODE_CODE',
      });
      assert.equal(writeTestRes.ok, true);

      const testRun = await mcpManager.callToolForAgent({
        profile: engBundle.effectiveProfile,
        qualifiedName: 'mcp__mcp_local_sandbox__run_all_sandbox_tests',
        args: { workspaceDir: 'RUN-1/branch-v1-main' },
        scopeKey: 'RUN-1:NODE_CODE',
      });
      assert.equal(testRun.ok, true);
      assert.equal((JSON.parse(testRun.content) as { passed: boolean }).passed, true);

      const stopPass = await pipeline.runStopHooks(
        {
          runId: 'RUN-1',
          nodeId: 'NODE_CODE',
          agentId: engineer.agentId,
          candidateContent: '{}',
          planSteps: [{ id: 's1', title: '编写并通过测试', status: 'done' }],
          toolsInvoked: [
            'mcp__mcp_local_sandbox__write_file',
            'mcp__mcp_local_sandbox__run_all_sandbox_tests',
          ],
          requiredTools: engBundle.effectiveRequiredTools,
          toolOutputs: [
            {
              toolName: 'mcp__mcp_local_sandbox__run_all_sandbox_tests',
              output: testRun.content,
            },
          ],
        },
        engBundle.hooks,
      );
      assert.equal(stopPass.allowStop, true);

      // 4. 动态注册第三方自定义插件，无需改动运行时代码
      pluginRegistry.registerPlugin({
        pluginId: 'plugin_custom_legal_audit',
        name: '法务条款强制核对插件',
        description: '仅挂载给法务评审 Agent',
        category: 'compliance',
        version: '1.0.0',
        isBuiltin: false,
        providedToolNames: [],
        providedSkillIds: [],
        requiredVerificationTools: ['search_kb'],
        promptAddendum: '必须核查违约金上限条款。',
      });
      const legalAgent = createDefaultAgentProfile({
        agentId: 'agent_legal_custom',
        name: '法务审核员',
        personaSystemPrompt: '我是法务审核专家',
        pluginIds: ['plugin_custom_legal_audit'],
      });
      const legalBundle = pluginRegistry.resolveForProfile(legalAgent);
      assert.ok(legalBundle.promptAddendum.includes('违约金上限'));
      assert.ok(legalBundle.effectiveRequiredTools.includes('search_kb'));
      assert.equal(legalBundle.effectiveProfile.mcpServers.length, 0);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('blueprintSnapshot 支持持久化和重启恢复，不丢失通用/插件化流程节点名称', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentic-bp-persist-'));
    try {
      const f1 = new WorkflowOrchestratorFacade({
        persistenceDir: tempDir,
        sandboxRootDir: path.join(tempDir, 'sandbox'),
      });
      const run = await f1.startBlueprintWorkflow({
        blueprintId: 'general_project_delivery',
        proposal: new ProjectProposalContract({
          proposalId: 'PROP-BP-PERSIST',
          title: '蓝图持久化验证',
          summary: '验证重启后自定义蓝图节点与人设名称完整保留',
          requirements: { REQ_1: '完成调研与策划' },
        }),
        initiatorActor: '王总管',
        initiatorUserId: 'user-admin-01',
      });

      // 重新实例化，模拟进程重启恢复
      const f2 = new WorkflowOrchestratorFacade({
        persistenceDir: tempDir,
        sandboxRootDir: path.join(tempDir, 'sandbox'),
      });
      const res = f2.restoreFromPersistence();
      assert.ok(res.runIds.includes(run.runId));
      const dash = f2.buildWorkbenchDashboardState(run.runId, 'user-admin-01') as {
        run: {
          blueprintSnapshot?: {
            blueprintId: string;
            nodes: ReadonlyArray<{ nodeId: string; slotName: string }>;
          } | null;
        };
      };
      assert.equal(dash.run.blueprintSnapshot?.blueprintId, 'general_project_delivery');
      const researchNode = dash.run.blueprintSnapshot?.nodes.find(
        (n) => n.nodeId === 'NODE_RESEARCH',
      );
      assert.equal(researchNode?.slotName, '背景调研与洞察');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('长程任务默认 Token 预算提升至百万级且支持 tokenBudgetLimit=0（不限）', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentic-budget-long-'));
    try {
      const f = new WorkflowOrchestratorFacade({
        persistenceDir: tempDir,
        sandboxRootDir: path.join(tempDir, 'sandbox'),
      });
      const fullstackBp = f.blueprintStore.getBlueprint('fullstack_engineering_harness');
      const generalBp = f.blueprintStore.getBlueprint('general_project_delivery');
      assert.equal(fullstackBp?.guardrails.tokenBudgetLimit, 3_000_000);
      assert.equal(generalBp?.guardrails.tokenBudgetLimit, 1_500_000);

      const enterpriseCfg = WorkflowDslLoader.loadFromFile(
        path.resolve('configs/workflows/enterprise_sdlc.yaml'),
      );
      assert.equal(enterpriseCfg.guardrails.tokenBudgetLimit, 1_500_000);

      const unlimitedCfg = WorkflowDslLoader.parseFromString(
        `workflow:\n  id: 'wf_unlimited_yaml'\n  name: 'Unlimited Budget Test'\n  guardrails:\n    tokenBudgetLimit: 0\n  stages:\n    - stageId: 'STAGE_1_PM'\n      displayName: 'PM'\n      agentRole: 'PM_AGENT'\n      modelTier: 'PRIVACY_SENSITIVE'\n      gatePolicy:\n        mode: 'RISK_BASED'\n        lowRiskAction: 'AUTO_PASS_WITH_AUDIT'\n        highRiskAction: 'BLOCK_FOR_HUMAN'\n        ownerRole: 'PM'\n`,
        'unlimited-yaml',
      );
      assert.equal(unlimitedCfg.guardrails.tokenBudgetLimit, 0);

      assert.throws(() =>
        WorkflowDslLoader.parseFromString(
          `workflow:\n  id: 'wf_invalid_budget'\n  name: 'Invalid Budget'\n  guardrails:\n    tokenBudgetLimit: 500\n  stages:\n    - stageId: 'STAGE_1_PM'\n      displayName: 'PM'\n      agentRole: 'PM_AGENT'\n      modelTier: 'PRIVACY_SENSITIVE'\n      gatePolicy:\n        mode: 'RISK_BASED'\n        lowRiskAction: 'AUTO_PASS_WITH_AUDIT'\n        highRiskAction: 'BLOCK_FOR_HUMAN'\n        ownerRole: 'PM'\n`,
          'invalid-yaml',
        ),
      );

      // 蓝图配置 tokenBudgetLimit=0 时以不限预算运行，不触发 ABORTED_TOKEN_BUDGET
      f.blueprintStore.upsertBlueprint({
        ...generalBp!,
        blueprintId: 'wf_unlimited_bp',
        name: '不限预算长程工作流',
        isBuiltinTemplate: false,
        guardrails: {
          ...generalBp!.guardrails,
          tokenBudgetLimit: 0,
        },
      });
      const run = await f.startBlueprintWorkflow({
        blueprintId: 'wf_unlimited_bp',
        proposal: new ProjectProposalContract({
          proposalId: 'PROP-UNLIMITED-0',
          title: '长程不限预算验证',
          summary: '验证 tokenBudgetLimit=0 不触发预算熔断',
          requirements: { REQ_1: '完成全部协同节点' },
        }),
        initiatorActor: '王总管',
        initiatorUserId: 'user-admin-01',
      });
      assert.notEqual(run.getStatus(), 'ABORTED_TOKEN_BUDGET');
      assert.equal(run.getTokenBudget(), 0);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('收敛返工/重试默认上限、支持沙箱跨分支增量继承及单次轻量 JSON 修复免重跑 ReAct', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentic-rework-tight-'));
    try {
      const f = new WorkflowOrchestratorFacade({
        persistenceDir: tempDir,
        sandboxRootDir: path.join(tempDir, 'sandbox'),
      });
      const fullstackBp = f.blueprintStore.getBlueprint('fullstack_engineering_harness');
      const generalBp = f.blueprintStore.getBlueprint('general_project_delivery');
      assert.equal(fullstackBp?.guardrails.maxExecutionRetries, 1);
      assert.equal(generalBp?.guardrails.maxExecutionRetries, 1);
      assert.equal(fullstackBp?.edges.find((e) => e.kind === 'LOOP_BACK')?.maxLoops, 1);
      assert.equal(generalBp?.edges.find((e) => e.kind === 'LOOP_BACK')?.maxLoops, 1);
      const enterpriseCfg = WorkflowDslLoader.loadFromFile(
        path.resolve('configs/workflows/enterprise_sdlc.yaml'),
      );
      assert.equal(enterpriseCfg.guardrails.maxExecutionRetries, 1);

      // 沙箱跨分支增量继承：跳过 .git 和 node_modules，保留已有业务代码文件
      const runId = 'RUN-INHERIT-01';
      const v1Dir = f.sandboxManager.resolveWorkspacePath(runId, 'branch-v1-main');
      fs.mkdirSync(path.join(v1Dir, 'src'), { recursive: true });
      fs.mkdirSync(path.join(v1Dir, '.git'), { recursive: true });
      fs.mkdirSync(path.join(v1Dir, 'node_modules/pkg'), { recursive: true });
      fs.writeFileSync(path.join(v1Dir, 'src/service.mjs'), 'export const ok = true;\n', 'utf-8');
      fs.writeFileSync(path.join(v1Dir, '.git/HEAD'), 'ref: refs/heads/main\n', 'utf-8');
      fs.writeFileSync(
        path.join(v1Dir, 'node_modules/pkg/index.js'),
        'module.exports = 1;\n',
        'utf-8',
      );

      const copiedCount = f.sandboxManager.copyWorkspaceFiles(
        runId,
        'branch-v1-main',
        'branch-v2-rollback-NODE_FULLSTACK_CODE',
      );
      assert.equal(copiedCount, 1);
      const v2Dir = f.sandboxManager.resolveWorkspacePath(
        runId,
        'branch-v2-rollback-NODE_FULLSTACK_CODE',
      );
      assert.equal(fs.existsSync(path.join(v2Dir, 'src/service.mjs')), true);
      assert.equal(fs.existsSync(path.join(v2Dir, '.git/HEAD')), false);
      assert.equal(fs.existsSync(path.join(v2Dir, 'node_modules/pkg/index.js')), false);

      // 单次轻量 JSON 修复：runtime.execute 仅执行 1 次，格式异常通过 1 次轻量修复恢复
      let executeCalls = 0;
      const mockRuntime: IAgentRuntime = {
        runtimeType: 'builtin',
        async execute() {
          executeCalls += 1;
          return {
            rawContent: '{ broken_json: true',
            promptPayload: 'prompt',
            tokensConsumed: 120,
            costUsd: 0.001,
            usageEstimated: false,
            usedLiveGateway: true,
            modelIdentifier: 'mock-repair-model',
            kbHitsCount: 0,
            loadedSkills: [],
            toolsInvoked: [],
            trace: [],
          };
        },
      };
      let repairCalls = 0;
      const gateway = new ModelRouterGateway(async () => {
        repairCalls += 1;
        return {
          id: 'repair-1',
          model: 'mock-repair-model',
          choices: [
            {
              message: {
                role: 'assistant',
                content: JSON.stringify({
                  summary: '通过单次轻量 JSON 修复完成交付',
                  coreRequirementIds: ['REQ_1'],
                  agentRationale: '按合规与验收证据校验通过',
                }),
              },
            },
          ],
          usage: { prompt_tokens: 30, completion_tokens: 40, total_tokens: 70 },
        };
      });
      const worker = new ConfigurableWorkerAgent({
        profile: createDefaultAgentProfile({
          agentId: 'agent_json_repair_test',
          name: '修复测试员',
          personaSystemPrompt: '输出合规交付',
        }),
        nodeId: 'NODE_REPAIR_TEST',
        slotName: '格式修复核验',
        responsibilityPrompt: '输出合法 JSON',
        runtime: mockRuntime,
        eventBus: new WorkflowEventBus(),
        cacheManager: new PromptCacheManager(),
        fulfillmentTracker: new IntentFulfillmentTracker(),
        modelRouter: gateway,
        falseConsensusGuard: new FalseConsensusGuard(),
        maxExecutionRetries: 1,
      });
      const outcome = await worker.executeStagePipeline(
        new AgentExecutionInputContext({
          runId: 'RUN-JSONFIX-1',
          branchId: 'branch-v1-main',
          proposal: new ProjectProposalContract({
            proposalId: 'PROP-JSONFIX',
            title: 'JSON 修复免重跑测试',
            summary: '验证轻量修复不触发二次 ReAct',
            requirements: { REQ_1: '核心输出' },
          }),
          upstreamArtifacts: new Map(),
        }),
        { skipCache: true },
      );
      assert.equal(executeCalls, 1, 'runtime.execute 不应被全量重跑第二次');
      assert.equal(repairCalls, 1, '应触发 1 次轻量 JSON 修复');
      assert.equal(outcome.artifact.summary, '通过单次轻量 JSON 修复完成交付');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
