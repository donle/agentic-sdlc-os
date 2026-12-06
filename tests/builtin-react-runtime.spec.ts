/**
 * @file builtin-react-runtime.spec.ts
 * @description Phase 3 验收测试：验证自建通用 Agent 内核（多轮 ReAct Tool-Calling、渐进式 Skill 加载、
 * Agentic RAG、超长结果落盘 Scratchpad、独立盲审自查与自动修补）、ConfigurableWorkerAgent 全生命周期、
 * 以及 ACP 可选扩展点（JSON-RPC 2.0 握手/权限审批/强制本地脱敏网关路由）。
 */

import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { AgentExecutionInputContext } from '../src/agents/AbstractWorkerAgent.ts';
import { ConfigurableWorkerAgent } from '../src/agents/ConfigurableWorkerAgent.ts';
import { AgentKnowledgeBaseEngine } from '../src/agents/knowledge/AgentKnowledgeBaseEngine.ts';
import { AgentMcpManager } from '../src/agents/mcp/AgentMcpManager.ts';
import {
  AcpRuntimeAdapter,
  type AcpJsonRpcTransport,
} from '../src/agents/runtime/AcpRuntimeAdapter.ts';
import { BuiltinAgentRuntime } from '../src/agents/runtime/BuiltinAgentRuntime.ts';
import { SkillRegistry } from '../src/agents/skills/SkillRegistry.ts';
import { createDefaultAgentProfile } from '../src/domain/agentProfile.ts';
import { DynamicJsonArtifactContract, ProjectProposalContract } from '../src/domain/contracts.ts';
import { WorkflowEventBus } from '../src/patterns/EventBus.ts';
import { FalseConsensusGuard } from '../src/patterns/FalseConsensusGuard.ts';
import {
  ModelRouterGateway,
  type OpenAiCompatibleChatRequest,
} from '../src/patterns/ModelRouterGateway.ts';
import { IntentFulfillmentTracker } from '../src/telemetry/IntentFulfillmentTracker.ts';
import { PromptCacheManager } from '../src/telemetry/PromptCacheManager.ts';

describe('Phase 3 — 自建多轮 ReAct 内核、ConfigurableWorkerAgent 与 ACP 扩展测试', () => {
  it('1. BuiltinAgentRuntime 跑通多轮 ReAct（load_skill → search_kb → MCP 超长落盘 → 独立盲审打回自修）', async () => {
    const kbEngine = new AgentKnowledgeBaseEngine();
    kbEngine.createKnowledgeBase({ kbId: 'kb_legal', name: '法务红线库' });
    kbEngine.ingestDocument({
      kbId: 'kb_legal',
      title: '采购违约金制度',
      content: '采购合同违约金最高不得超过 20%，且禁止无限连带赔偿。',
    });

    const skillRegistry = new SkillRegistry();
    skillRegistry.upsertSkill({
      skillId: 'skill_legal_clause',
      name: '合同条款精审',
      summary: '核对违约金上限与赔偿责任',
      loadMode: 'ON_DEMAND',
      triggerHints: ['合同', '违约金'],
      instructionMarkdown: '必须先查询法务红线库并引用违约金上限 20% 条款。',
      acceptanceChecklist: ['明确核验了违约金上限 20%'],
    });

    const mcpManager = new AgentMcpManager();
    mcpManager.registerInProcessServer('mcp_contract_repo', {
      listTools: async () => [{ name: 'fetch_clause_text', description: '读取合同原文条款' }],
      callTool: async () =>
        `第七条违约责任：乙方违约金为合同总额 35%。${'附属说明文字。'.repeat(400)}`,
    });

    let llmStep = 0;
    const capturedRequests: OpenAiCompatibleChatRequest[] = [];
    const modelRouter = new ModelRouterGateway(async (_url, payload) => {
      capturedRequests.push(payload);
      llmStep += 1;

      // Turn 1: Agent 主动调用 load_skill 与 search_kb
      if (llmStep === 1) {
        return {
          id: 'r1',
          model: payload.model,
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: 'tc1',
                    type: 'function',
                    function: {
                      name: 'load_skill',
                      arguments: JSON.stringify({ skillId: 'skill_legal_clause' }),
                    },
                  },
                  {
                    id: 'tc2',
                    type: 'function',
                    function: {
                      name: 'search_kb',
                      arguments: JSON.stringify({ query: '违约金上限' }),
                    },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 120, completion_tokens: 40, total_tokens: 160 },
        };
      }

      // Turn 2: Agent 调用专属 MCP 获取合同超长条款
      if (llmStep === 2) {
        return {
          id: 'r2',
          model: payload.model,
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: 'tc3',
                    type: 'function',
                    function: {
                      name: 'mcp__mcp_contract_repo__fetch_clause_text',
                      arguments: JSON.stringify({ contractId: 'CT-2026' }),
                    },
                  },
                ],
              },
            },
          ],
          usage: { prompt_tokens: 180, completion_tokens: 30, total_tokens: 210 },
        };
      }

      // Turn 3: 初版产出（故意遗漏风险标签以触发独立盲审）
      if (llmStep === 3) {
        return {
          id: 'r3',
          model: payload.model,
          choices: [
            {
              message: {
                role: 'assistant',
                content: JSON.stringify({
                  summary: '合同初审完成，发现违约金 35%',
                  coreRequirementIds: ['REQ_CLAUSE'],
                  declaredRiskLevel: 'LOW',
                  riskFlags: [],
                  passed: true,
                }),
              },
            },
          ],
          usage: { prompt_tokens: 220, completion_tokens: 60, total_tokens: 280 },
        };
      }

      // Turn 4: 独立盲审（Fresh-Context Critique）拦截低报风险
      if (llmStep === 4) {
        return {
          id: 'r4',
          model: payload.model,
          choices: [
            {
              message: {
                role: 'assistant',
                content: JSON.stringify({
                  passed: false,
                  issues: ['违约金 35% 超出红线 20%，不得标为 LOW 且必须补充 riskFlags'],
                }),
              },
            },
          ],
          usage: { prompt_tokens: 150, completion_tokens: 45, total_tokens: 195 },
        };
      }

      // Turn 5: 自动局部修补后交卷
      return {
        id: 'r5',
        model: payload.model,
        choices: [
          {
            message: {
              role: 'assistant',
              content: JSON.stringify({
                summary: '合同违约金 35% 超出企业红线 20%，建议驳回重谈',
                coreRequirementIds: ['REQ_CLAUSE'],
                declaredRiskLevel: 'HIGH',
                riskFlags: ['PENALTY_EXCEEDS_20_PERCENT'],
                passed: false,
                agentRationale: '对照法务红线库与第七条原文，35% 超出 20% 上限',
              }),
            },
          },
        ],
        usage: { prompt_tokens: 260, completion_tokens: 80, total_tokens: 340 },
      };
    });

    const runtime = new BuiltinAgentRuntime({ modelRouter, kbEngine, skillRegistry, mcpManager });
    const profile = createDefaultAgentProfile({
      agentId: 'agent_legal_pro',
      name: '高级法务审查员',
      personaSystemPrompt: '你是企业法务专家，严守合同红线。',
      knowledgeBaseIds: ['kb_legal'],
      skillIds: ['skill_legal_clause'],
      mcpServers: [
        {
          serverId: 'mcp_contract_repo',
          name: '合同库 MCP',
          transport: 'http',
          endpointOrCommand: 'inproc://contract',
        },
      ],
      runtime: { type: 'builtin', maxReActSteps: 6, enableIndependentCritique: true },
    });

    const worker = new ConfigurableWorkerAgent({
      profile,
      nodeId: 'SLOT_LEGAL_AUDIT',
      slotName: '法务红线审查',
      responsibilityPrompt: '核查合同违约责任是否违反企业制度',
      runtime,
      eventBus: new WorkflowEventBus(),
      cacheManager: new PromptCacheManager(false),
      fulfillmentTracker: new IntentFulfillmentTracker(),
      modelRouter,
      falseConsensusGuard: new FalseConsensusGuard(),
    });

    const proposal = new ProjectProposalContract({
      proposalId: 'PROP-LEGAL-1',
      title: '供应商年度框架采购合同',
      summary: '审查违约责任与付款条款',
      requirements: { REQ_CLAUSE: '核查违约金上限是否合规' },
    });

    const outcome = await worker.executeStagePipeline(
      new AgentExecutionInputContext({
        runId: 'RUN-LEGAL-1',
        branchId: 'branch-v1',
        proposal,
        upstreamArtifacts: new Map(),
      }),
    );

    assert.ok(outcome.artifact instanceof DynamicJsonArtifactContract);
    assert.equal(outcome.artifact.declaredRiskLevel, 'HIGH');
    assert.equal(outcome.artifact.passed, false);
    assert.deepEqual(outcome.artifact.riskFlags, ['PENALTY_EXCEEDS_20_PERCENT']);

    const rtTrace = worker.getLastRuntimeResult()!;
    assert.ok(rtTrace.toolsInvoked.includes('load_skill'));
    assert.ok(rtTrace.toolsInvoked.includes('search_kb'));
    assert.ok(rtTrace.toolsInvoked.includes('mcp__mcp_contract_repo__fetch_clause_text'));
    assert.equal(rtTrace.kbHitsCount, 1);
    assert.equal(rtTrace.critiquePassed, false);
    // 验证超长 MCP 输出触发了 Scratchpad 自动转存（对话历史中出现 overflow_ 指针）
    const hasOverflowNotice = capturedRequests.some((req) =>
      req.messages.some((m) =>
        (m.content ?? '').includes('overflow_mcp__mcp_contract_repo__fetch_clause_text'),
      ),
    );
    assert.equal(hasOverflowNotice, true);
  });

  it('2. BuiltinAgentRuntime 离线模式自动检索知识库并产出合法 DynamicJsonArtifactContract', async () => {
    const kbEngine = new AgentKnowledgeBaseEngine();
    kbEngine.createKnowledgeBase({ kbId: 'kb_ops', name: '运维规范库' });
    kbEngine.ingestDocument({
      kbId: 'kb_ops',
      title: '发布窗口规范',
      content: '生产环境变更仅允许在周二至周四 10:00-16:00 执行。',
    });

    const modelRouter = new ModelRouterGateway(); // 无 live transport → 离线确定性路径
    const runtime = new BuiltinAgentRuntime({
      modelRouter,
      kbEngine,
      skillRegistry: new SkillRegistry(),
      mcpManager: new AgentMcpManager(),
    });
    const profile = createDefaultAgentProfile({
      agentId: 'agent_ops',
      name: '发布审批员',
      personaSystemPrompt: '核查生产发布窗口规范',
      knowledgeBaseIds: ['kb_ops'],
      skillIds: ['skill_evidence_grounded_review'],
    });
    const worker = new ConfigurableWorkerAgent({
      profile,
      nodeId: 'SLOT_OPS_CHECK',
      slotName: '发布窗口核查',
      responsibilityPrompt: '核查变更发布窗口',
      runtime,
      eventBus: new WorkflowEventBus(),
      cacheManager: new PromptCacheManager(false),
      fulfillmentTracker: new IntentFulfillmentTracker(),
      modelRouter,
      falseConsensusGuard: new FalseConsensusGuard(),
    });

    const outcome = await worker.executeStagePipeline(
      new AgentExecutionInputContext({
        runId: 'RUN-OPS-1',
        branchId: 'branch-v1',
        proposal: new ProjectProposalContract({
          proposalId: 'PROP-OPS',
          title: '生产发布窗口检查',
          summary: '检查周三变更窗口',
          requirements: { REQ_WIN: '符合周二至周四发布规范' },
        }),
        upstreamArtifacts: new Map(),
      }),
    );

    assert.equal(outcome.usedFallbackTemplate, true);
    assert.equal(outcome.artifact.validateContractIntegrity().isValid(), true);
    assert.equal(worker.getLastRuntimeResult()?.kbHitsCount, 1);
  });

  it('3. AcpRuntimeAdapter 走通 JSON-RPC 2.0 握手、session/new、权限回调与本地网关环境变量强制注入', async () => {
    const modelRouter = new ModelRouterGateway();
    let capturedEnv: Record<string, string> = {};
    let receivedMcpCount = 0;
    let permissionChecked = false;

    const adapter = new AcpRuntimeAdapter({
      modelRouter,
      transportFactory: async ({ env }) => {
        capturedEnv = { ...env };
        let notifCb: ((m: string, p: Record<string, unknown>) => void) | null = null;
        let reqCb:
          ((m: string, p: Record<string, unknown>) => Promise<Record<string, unknown>>) | null =
          null;

        const mockTransport: AcpJsonRpcTransport = {
          onNotification: (h) => {
            notifCb = h;
          },
          onServerRequest: (h) => {
            reqCb = h;
          },
          sendRequest: async (method, params) => {
            if (method === 'initialize') {
              return { protocolVersion: '1' };
            }
            if (method === 'session/new') {
              receivedMcpCount = Array.isArray(params.mcpServers) ? params.mcpServers.length : 0;
              return { sessionId: 'acp-sess-001' };
            }
            if (method === 'session/prompt') {
              notifCb?.('session/update', { text: '正在分析代码改动', toolName: 'read_file' });
              const perm = await reqCb?.('session/request_permission', {
                toolName: 'run_shell',
                args: { cmd: 'npm test' },
                reason: '执行回归单测',
              });
              assert.equal(perm?.granted, true);
              return {
                content: JSON.stringify({
                  summary: 'ACP Agent 已完成沙箱代码实现与单测',
                  coreRequirementIds: ['REQ_1'],
                  passed: true,
                }),
                tokensConsumed: 320,
              };
            }
            return {};
          },
          close: async () => undefined,
        };
        return mockTransport;
      },
    });

    const profile = createDefaultAgentProfile({
      agentId: 'agent_acp_coder',
      name: 'ACP 编码特种兵',
      personaSystemPrompt: '执行隔离代码修改',
      mcpServers: [
        {
          serverId: 'mcp_git',
          name: 'Git MCP',
          transport: 'http',
          endpointOrCommand: 'http://127.0.0.1:9001/mcp',
        },
      ],
      runtime: {
        type: 'acp',
        maxReActSteps: 8,
        enableIndependentCritique: false,
        acpCommand: 'mock-acp-cli',
        acpArgs: ['agent', 'stdio'],
        enforceLocalGateway: true,
      },
    });

    const res = await adapter.execute({
      profile,
      runId: 'RUN-ACP',
      branchId: 'branch-v1',
      nodeId: 'SLOT_CODE',
      slotName: '编码执行',
      responsibilityPrompt: '修改代码并跑测试',
      proposal: new ProjectProposalContract({
        proposalId: 'PROP-ACP',
        title: 'ACP 集成验证',
        summary: '验证 ACP 会话',
        requirements: { REQ_1: '完成编码' },
      }),
      upstreamArtifacts: new Map(),
      historicalLessons: [],
      humanFeedbackDirective: null,
      attemptIndex: 0,
      onPermissionCheck: async (act) => {
        permissionChecked = act.toolName === 'run_shell';
        return { allowed: true, reason: '低风险单测放行' };
      },
    });

    assert.equal(receivedMcpCount, 1);
    assert.equal(permissionChecked, true);
    assert.ok(capturedEnv.OPENAI_BASE_URL?.includes('/v1'));
    assert.equal(res.tokensConsumed, 320);
    assert.ok(res.toolsInvoked.includes('read_file'));
  });
});
