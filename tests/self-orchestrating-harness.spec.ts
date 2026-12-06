/**
 * @file self-orchestrating-harness.spec.ts
 * @description 完整自我编排 Harness 原语验收套件（覆盖剩余 9 项核心能力）：
 * 1. 真实 `stdio` MCP 子进程生命周期托管（拉起 Node JSON-RPC 2.0 MCP 脚本 → tools/list → tools/call → dispose）；
 * 2. 受控本地沙箱 MCP Server（路径越狱拦截 + eval 静态安全拦截 + write_file + 真实 node --test）；
 * 3. `update_plan` + 确定性 `StopHook` 交卷闸门（未完成清单/未调必跑验证工具拦截 → 补齐后放行）；
 * 4. `PreToolUse` / `PostToolUse` 拦截器 + 事中工具审批断点挂起与无损续跑（Checkpoint Suspend/Resume）；
 * 5. `delegate_to_agent` 受控子代理自主委托（上下文隔离 + 递归深度保护）；
 * 6. `MetaArchitectService` 自然语言自动设计工作流蓝图 + 自动匹配已有 Agent + 输出空位新建配方；
 * 7. 运行期动态 Map-Reduce 扇出裂变（父节点吐出 subtasks → 动态生成并行子节点 → 自动汇入下游）；
 * 8. 运行期动态重规划插槽（`replanInsertNode`）；
 * 9. 自我进化 Harness（A/B Eval Skill 自动调优器）。
 */

import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';

import { AgentMcpManager } from '../src/agents/mcp/AgentMcpManager.ts';
import { LocalSandboxMcpServer } from '../src/agents/mcp/LocalSandboxMcpServer.ts';
import { createDefaultAgentProfile } from '../src/domain/agentProfile.ts';
import { ProjectProposalContract } from '../src/domain/contracts.ts';
import type { WorkflowBlueprint } from '../src/domain/workflowBlueprint.ts';
import { WorkflowOrchestratorFacade } from '../src/engine/WorkflowOrchestratorFacade.ts';

describe('Self-Orchestrating Harness — 完整 9 项高级能力验收测试', () => {
  it('1. 真实 stdio MCP 子进程托管：initialize → tools/list → tools/call → dispose', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-stdio-mcp-'));
    const serverScript = path.join(tmpDir, 'mock-stdio-mcp.mjs');
    fs.writeFileSync(
      serverScript,
      [
        "import readline from 'node:readline';",
        'const rl = readline.createInterface({ input: process.stdin });',
        'rl.on("line", (line) => {',
        '  const msg = JSON.parse(line);',
        '  if (msg.id === undefined) return;',
        '  if (msg.method === "initialize") {',
        '    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2024-11-05" } }) + "\\n");',
        '  } else if (msg.method === "tools/list") {',
        '    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { tools: [{ name: "calc_tax", description: "计算增值税" }] } }) + "\\n");',
        '  } else if (msg.method === "tools/call") {',
        '    const amount = Number(msg.params?.arguments?.amount ?? 0);',
        '    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: `tax=${amount * 0.13}` }] } }) + "\\n");',
        '  }',
        '});',
      ].join('\n'),
      'utf-8',
    );

    const mgr = new AgentMcpManager();
    try {
      const profile = createDefaultAgentProfile({
        agentId: 'agent_tax',
        name: '税务专员',
        personaSystemPrompt: '核查税务金额',
        mcpServers: [
          {
            serverId: 'tax_stdio',
            name: '本地税务 stdio MCP',
            transport: 'stdio',
            endpointOrCommand: process.execPath,
            args: [serverScript],
          },
        ],
      });

      const discovered = await mgr.discoverToolsForAgent(profile);
      assert.equal(discovered.tools.length, 1);
      assert.equal(discovered.tools[0].qualifiedName, 'mcp__tax_stdio__calc_tax');

      const called = await mgr.callToolForAgent({
        profile,
        qualifiedName: 'mcp__tax_stdio__calc_tax',
        args: { amount: 1000 },
        scopeKey: 'stdio-test',
      });
      assert.equal(called.ok, true);
      assert.equal(called.content, 'tax=130');
    } finally {
      mgr.disposeAllStdioClients();
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('2. LocalSandboxMcpServer：路径越狱拦截、eval 安全扫描拦截、文件写入与真实 node --test 运行', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-local-sandbox-'));
    try {
      const sb = new LocalSandboxMcpServer({ rootDir: tmpDir });
      // 路径越狱拦截
      await assert.rejects(
        () => sb.callTool('read_file', { path: '../../etc/passwd' }),
        /路径越界/,
      );
      // eval 危险写入拦截
      await assert.rejects(
        () => sb.callTool('write_file', { path: 'bad.mjs', content: 'eval("1+1")' }),
        /静态安全扫描拦截/,
      );
      // 合法写入源码与单测并真实执行 node --test
      await sb.callTool('write_file', {
        path: 'math.mjs',
        content: 'export function add(a, b) { return a + b; }\n',
      });
      await sb.callTool('write_file', {
        path: 'math.test.mjs',
        content: [
          "import assert from 'node:assert/strict';",
          "import { test } from 'node:test';",
          "import { add } from './math.mjs';",
          "test('add works', () => { assert.equal(add(2, 3), 5); });",
        ].join('\n'),
      });
      const grepRes = JSON.parse(
        await sb.callTool('grep_files', { query: 'export function add' }),
      ) as {
        matches: unknown[];
      };
      assert.equal(grepRes.matches.length, 1);

      const testRes = JSON.parse(
        await sb.callTool('run_sandbox_test', { testFile: 'math.test.mjs' }),
      ) as { passed: boolean; exitCode: number };
      assert.equal(testRes.passed, true);
      assert.equal(testRes.exitCode, 0);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('3. Plan/StopHook 强校验 + PreToolUse 事中断点审批挂起/续跑 + delegate_to_agent 子代理委托', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-harness-core-'));
    try {
      const facade = new WorkflowOrchestratorFacade({
        persistenceDir: path.join(tmpDir, 'data'),
        sandboxRootDir: path.join(tmpDir, 'sandbox'),
      });

      // 注册一个高危工具需要人工事中审批的 PreToolUse 钩子 + PostToolUse 标记钩子
      facade.builtinRuntime.hookPipeline.register({
        name: 'sensitive-mcp-approval-gate',
        preToolUse(ctx) {
          if (ctx.toolName === 'mcp__erp_srv__submit_order') {
            return { action: 'REQUIRE_APPROVAL', reason: '订单提交涉及资金变更，需主管事中审批' };
          }
          return { action: 'ALLOW' };
        },
        postToolUse(ctx) {
          return { output: `${ctx.rawOutput} [AUDITED_BY_HOOK]` };
        },
      });

      facade.mcpManager.registerInProcessServer('erp_srv', {
        listTools: async () => [{ name: 'submit_order', description: '提交采购订单' }],
        callTool: async (_name, args) => `ORDER_CREATED:${JSON.stringify(args)}`,
      });

      // 准备一个主 Agent 和一个可被委托的专家子 Agent
      facade.agentConfigStore.upsertProfile(
        createDefaultAgentProfile({
          agentId: 'ag_helper_specialist',
          name: '价格审计子专家',
          personaSystemPrompt: '核查报价合理性',
          status: 'READY',
          runtime: { type: 'builtin', maxReActSteps: 3, enableIndependentCritique: false },
        }),
      );
      facade.agentConfigStore.upsertProfile(
        createDefaultAgentProfile({
          agentId: 'ag_buyer_lead',
          name: '采购主执行官',
          personaSystemPrompt: '负责先建计划、委托价格核查、再提交采购订单',
          status: 'READY',
          mcpServers: [
            {
              serverId: 'erp_srv',
              name: 'ERP MCP',
              transport: 'http',
              endpointOrCommand: 'inproc://erp',
            },
          ],
          runtime: { type: 'builtin', maxReActSteps: 8, enableIndependentCritique: false },
        }),
      );

      let turn = 0;
      facade.modelRouter.setHttpTransport(async (_url, payload) => {
        const sys = payload.messages[0]?.content ?? '';
        // 子代理被委托调用时的响应（仅匹配子代理自身角色头，避免匹配主代理系统提示中的同伴目录）
        if (sys.startsWith('你是工作流岗位【价格审计子专家')) {
          return {
            id: 'sub-1',
            model: payload.model,
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: JSON.stringify({
                    summary: '报价低于市场均价 8%，价格合理',
                    coreRequirementIds: ['SUB_REQ'],
                    passed: true,
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 60, completion_tokens: 30, total_tokens: 90 },
          };
        }

        turn += 1;
        // Turn 1: 建立 plan（标记 step1 进行中）并自主委托子代理核查价格
        if (turn === 1) {
          return {
            id: 't1',
            model: payload.model,
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: '',
                  tool_calls: [
                    {
                      id: 'c1',
                      type: 'function',
                      function: {
                        name: 'update_plan',
                        arguments: JSON.stringify({
                          steps: [
                            { id: 's1', title: '委托价格核查', status: 'in_progress' },
                            { id: 's2', title: '提交 ERP 订单', status: 'pending' },
                          ],
                        }),
                      },
                    },
                    {
                      id: 'c2',
                      type: 'function',
                      function: {
                        name: 'delegate_to_agent',
                        arguments: JSON.stringify({
                          agentId: 'ag_helper_specialist',
                          subtaskTitle: '核查云算力报价',
                          subtaskPrompt: '核查该采购报价是否合理',
                        }),
                      },
                    },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 80, completion_tokens: 40, total_tokens: 120 },
          };
        }
        // Turn 2: 试图在计划未完成时提前交卷 → 应被 PlanAndVerificationStopHook 拦截！
        if (turn === 2) {
          return {
            id: 't2',
            model: payload.model,
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: JSON.stringify({
                    summary: '草率提前交卷',
                    coreRequirementIds: ['REQ_BUY'],
                  }),
                },
              },
            ],
            usage: { prompt_tokens: 90, completion_tokens: 30, total_tokens: 120 },
          };
        }
        // Turn 3: 被 StopHook 拦回后，发起高危 MCP submit_order → 触发事中审批断点挂起！
        if (turn === 3) {
          return {
            id: 't3',
            model: payload.model,
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: '',
                  tool_calls: [
                    {
                      id: 'c3',
                      type: 'function',
                      function: {
                        name: 'mcp__erp_srv__submit_order',
                        arguments: JSON.stringify({ orderId: 'PO-999' }),
                      },
                    },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 100, completion_tokens: 30, total_tokens: 130 },
          };
        }
        // Turn 4 (断点恢复后): 将 plan 全部标为 done
        if (turn === 4) {
          return {
            id: 't4',
            model: payload.model,
            choices: [
              {
                message: {
                  role: 'assistant',
                  content: '',
                  tool_calls: [
                    {
                      id: 'c4',
                      type: 'function',
                      function: {
                        name: 'update_plan',
                        arguments: JSON.stringify({
                          steps: [
                            { id: 's1', title: '委托价格核查', status: 'done' },
                            { id: 's2', title: '提交 ERP 订单', status: 'done' },
                          ],
                        }),
                      },
                    },
                  ],
                },
              },
            ],
            usage: { prompt_tokens: 110, completion_tokens: 30, total_tokens: 140 },
          };
        }
        // Turn 5: 最终合法交卷
        return {
          id: 't5',
          model: payload.model,
          choices: [
            {
              message: {
                role: 'assistant',
                content: JSON.stringify({
                  summary: '已委托子专家确认报价合理并获批提交采购订单 PO-999',
                  coreRequirementIds: ['REQ_BUY'],
                  passed: true,
                }),
              },
            },
          ],
          usage: { prompt_tokens: 120, completion_tokens: 40, total_tokens: 160 },
        };
      });

      const bp: WorkflowBlueprint = {
        blueprintId: 'wf_buy_harness',
        name: '事中审批与委托流',
        description: '测试 StopHook + 事中断点 + 子代理委托',
        version: 1,
        status: 'READY',
        guardrails: {
          maxNegotiationTurns: 2,
          maxExecutionRetries: 1,
          tokenBudgetLimit: 80000,
          enableSemanticCache: false,
          enableFalseConsensusDiffGuard: true,
          highRiskScoreThreshold: 60,
        },
        nodes: [
          {
            nodeId: 'SLOT_BUY',
            slotName: '采购执行岗',
            responsibilityPrompt: '委托查价并下单',
            boundAgentId: 'ag_buyer_lead',
            requiredVerificationTools: ['submit_order'],
            gatePolicy: {
              mode: 'RISK_BASED',
              lowRiskAction: 'AUTO_PASS_WITH_AUDIT',
              highRiskAction: 'BLOCK_FOR_HUMAN',
              ownerRole: '采购主管',
            },
          },
        ],
        edges: [],
        createdAtIso: new Date().toISOString(),
        updatedAtIso: new Date().toISOString(),
      };
      facade.blueprintStore.upsertBlueprint(bp);

      const run = await facade.startBlueprintWorkflow({
        blueprintId: 'wf_buy_harness',
        proposal: new ProjectProposalContract({
          proposalId: 'PROP-BUY',
          title: '采购服务器',
          summary: '下单采购',
          requirements: { REQ_BUY: '完成查价并下单' },
        }),
        initiatorActor: '王总管',
      });

      // 此时应停在事中审批断点（PAUSED_AT_HUMAN_GATE）
      assert.equal(run.getStatus(), 'PAUSED_AT_HUMAN_GATE');
      const pendingCps = facade.builtinRuntime.checkpointStore.listCheckpoints({
        runId: run.runId,
        status: 'PENDING_APPROVAL',
      });
      assert.equal(pendingCps.length, 1);
      assert.equal(pendingCps[0].pendingToolCall.name, 'mcp__erp_srv__submit_order');

      // 人类批准该工具断点 → 无损续跑直至 COMPLETED
      const resumed = await facade.resolveToolCheckpointAndResume({
        checkpointId: pendingCps[0].checkpointId,
        approved: true,
        actorUserId: 'user-admin-01',
        comment: '价格合理，准予提交 PO-999',
      });
      assert.equal(resumed.getStatus(), 'COMPLETED');
      assert.equal(turn, 5);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('4. Meta-Architect 自动编排 + 动态 Map-Reduce 裂变 + 运行期 Re-Planning + A/B Skill 自动优化', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-meta-orch-'));
    try {
      const facade = new WorkflowOrchestratorFacade({
        persistenceDir: path.join(tmpDir, 'data'),
        sandboxRootDir: path.join(tmpDir, 'sandbox'),
      });

      // ① Meta-Architect 根据自然语言目标自动生成蓝图 + 匹配已有 Agent + 留空推荐新岗位
      const arch = await facade.metaArchitect.synthesizeBlueprint({
        businessGoal: '医疗器械供应商准入与合规审查',
        autoBindReadyAgents: true,
      });
      assert.ok(arch.blueprint.nodes.length >= 3);
      assert.ok(arch.recommendedNewAgents.length >= 1, '系统未覆盖的领域岗位应自动留空并给出配方');
      assert.equal(arch.blueprint.status, 'DRAFT');

      // ② 动态 Map-Reduce 扇出裂变 + 运行期动态重规划插槽
      facade.agentConfigStore.upsertProfile(
        createDefaultAgentProfile({
          agentId: 'ag_worker',
          name: '通用并行执行官',
          personaSystemPrompt: '执行分配的子任务',
          status: 'READY',
          skillIds: ['skill_evidence_grounded_review'],
          runtime: { type: 'builtin', maxReActSteps: 3, enableIndependentCritique: false },
        }),
      );

      facade.modelRouter.setHttpTransport(async (_url, payload) => {
        const userText = payload.messages[1]?.content ?? '';
        const isSplit = userText.includes('"slotId":"SLOT_SPLIT"');
        return {
          id: `mr-${Date.now()}`,
          model: payload.model,
          choices: [
            {
              message: {
                role: 'assistant',
                content: JSON.stringify({
                  summary: isSplit ? '已拆分为 3 个并行子审查单元' : '已完成本单元审查并汇总',
                  coreRequirementIds: ['REQ_MR'],
                  ...(isSplit ? { subtasks: ['资质审查', '质检报告审查', '财务资信审查'] } : {}),
                  passed: true,
                }),
              },
            },
          ],
          usage: { prompt_tokens: 60, completion_tokens: 40, total_tokens: 100 },
        };
      });

      const mrBp: WorkflowBlueprint = {
        blueprintId: 'wf_dynamic_mr',
        name: '动态 Map-Reduce 审查流',
        description: '拆解员动态裂变 N 个并行子节点再汇入汇总官',
        version: 1,
        status: 'READY',
        guardrails: {
          maxNegotiationTurns: 2,
          maxExecutionRetries: 1,
          tokenBudgetLimit: 80000,
          enableSemanticCache: false,
          enableFalseConsensusDiffGuard: true,
          highRiskScoreThreshold: 60,
        },
        nodes: [
          {
            nodeId: 'SLOT_SPLIT',
            slotName: '任务拆解官',
            responsibilityPrompt: '拆解子任务列表',
            boundAgentId: 'ag_worker',
            fanOutConfig: {
              itemsField: 'subtasks',
              childSlotNamePrefix: '子审查单元',
              childResponsibilityPrompt: '独立完成子项审查',
              childBoundAgentId: 'ag_worker',
              joinIntoNodeId: 'SLOT_REDUCE',
              maxFanOut: 5,
            },
            gatePolicy: {
              mode: 'RISK_BASED',
              lowRiskAction: 'AUTO_PASS_WITH_AUDIT',
              highRiskAction: 'BLOCK_FOR_HUMAN',
              ownerRole: '统筹官',
            },
          },
          {
            nodeId: 'SLOT_REDUCE',
            slotName: '汇总终审官',
            responsibilityPrompt: '汇总所有动态子任务结论',
            boundAgentId: 'ag_worker',
            gatePolicy: {
              mode: 'FORCE_HUMAN_GATE',
              lowRiskAction: 'BLOCK_FOR_HUMAN',
              highRiskAction: 'BLOCK_FOR_HUMAN',
              ownerRole: '总监',
            },
          },
        ],
        edges: [
          { edgeId: 'e_init', fromNodeId: 'SLOT_SPLIT', toNodeId: 'SLOT_REDUCE', kind: 'SEQUENCE' },
        ],
        createdAtIso: new Date().toISOString(),
        updatedAtIso: new Date().toISOString(),
      };
      facade.blueprintStore.upsertBlueprint(mrBp);

      const mrRun = await facade.startBlueprintWorkflow({
        blueprintId: 'wf_dynamic_mr',
        proposal: new ProjectProposalContract({
          proposalId: 'PROP-MR',
          title: '多维度供应商审核',
          summary: '动态裂变 3 项并行审核',
          requirements: { REQ_MR: '完成全维度审查' },
        }),
        initiatorActor: '王总管',
      });

      const finalBp = mrRun.getBlueprintSnapshot()!;
      const spawnedChildren = finalBp.nodes.filter((n) => n.nodeId.startsWith('SLOT_SPLIT__SUB_'));
      assert.equal(spawnedChildren.length, 3, '应动态裂变出 3 个并行子槽位');
      assert.equal(mrRun.getStatus(), 'PAUSED_AT_HUMAN_GATE');

      // ③ 运行期动态重规划：在 SLOT_REDUCE 前动态插入一个复核节点
      await facade.replanInsertNode({
        runId: mrRun.runId,
        beforeNodeId: 'SLOT_REDUCE',
        newNode: {
          nodeId: 'SLOT_EXTRA_AUDIT',
          slotName: '临时加审岗',
          responsibilityPrompt: '补充抽检',
          boundAgentId: 'ag_worker',
          gatePolicy: {
            mode: 'RISK_BASED',
            lowRiskAction: 'AUTO_PASS_WITH_AUDIT',
            highRiskAction: 'BLOCK_FOR_HUMAN',
            ownerRole: '审计员',
          },
        },
        reason: '发现高风险供应商，临时加一道抽检',
      });
      assert.ok(mrRun.getBlueprintSnapshot()!.nodes.some((n) => n.nodeId === 'SLOT_EXTRA_AUDIT'));

      // ④ 自我进化 Harness：A/B Eval Skill 自动优化器
      facade.modelRouter.setHttpTransport(null);
      facade.auditLedger.registerRejectionLesson(
        'SLOT_SPLIT' as never,
        '子任务拆分必须覆盖资质与财务维度',
        'ag_worker',
      );
      const optRes = await facade.playgroundService.autoOptimizeAgentSkill({
        agentId: 'ag_worker',
        targetSkillId: 'skill_evidence_grounded_review',
        autoApply: true,
      });
      assert.equal(optRes.accepted, true);
      assert.equal(optRes.applied, true);
      assert.ok(optRes.candidateSkill.instructionMarkdown.includes('资质与财务维度'));
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
