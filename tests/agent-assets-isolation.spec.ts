/**
 * @file agent-assets-isolation.spec.ts
 * @description Phase 2 验收测试：验证独立 Agent 配置、正向知识库隔离检索、渐进式 Skill 目录与按需加载、
 * 独立 MCP 工具发现/白名单/只读策略/脱敏与防死循环守卫，以及按 agentId 隔离的负向经验记忆。
 */

import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { AgentConfigStore } from '../src/agents/config/AgentConfigStore.ts';
import { AgentKnowledgeBaseEngine } from '../src/agents/knowledge/AgentKnowledgeBaseEngine.ts';
import { AgentMcpManager } from '../src/agents/mcp/AgentMcpManager.ts';
import { SkillRegistry } from '../src/agents/skills/SkillRegistry.ts';
import { createDefaultAgentProfile } from '../src/domain/agentProfile.ts';
import { WorkflowStageId } from '../src/domain/enums.ts';
import { NegativeExperienceRagEngine } from '../src/engine/NegativeExperienceRagEngine.ts';

describe('Phase 2 — 独立 Agent 资产层（知识库 / Skill / MCP 隔离）测试', () => {
  it('1. AgentKnowledgeBaseEngine 按 kbId 严格隔离检索并脱敏入库', async () => {
    const kbEngine = new AgentKnowledgeBaseEngine();
    const legalKb = kbEngine.createKnowledgeBase({
      kbId: 'kb_legal',
      name: '企业法务合同制度库',
      ownerAgentId: 'agent_legal',
    });
    const financeKb = kbEngine.createKnowledgeBase({
      kbId: 'kb_finance',
      name: '财务付款审批红线库',
      ownerAgentId: 'agent_finance',
    });

    kbEngine.ingestDocument({
      kbId: legalKb.kbId,
      title: '违约金与知识产权条款规范',
      content:
        '# 违约金上限\n所有采购合同违约金不得超过合同总额 20%，且禁止无限连带责任。\n\n# 联系密钥示例\n测试密钥 sk-secret1234567890abcd 不应明文留存。',
      tags: ['legal', 'contract'],
    });
    kbEngine.ingestDocument({
      kbId: financeKb.kbId,
      title: '预付款审批阈值',
      content: '# 预付款红线\n单笔预付款超过 30% 必须由 CFO 复核签字，否则自动驳回。',
      tags: ['finance', 'payment'],
    });

    const legalHits = await kbEngine.search({
      kbIds: ['kb_legal'],
      queryText: '违约金 无限连带责任',
      topK: 3,
    });
    assert.ok(legalHits.length >= 1);
    assert.ok(legalHits.every((h) => h.kbId === 'kb_legal'));
    assert.ok(!legalHits.some((h) => h.content.includes('sk-secret1234567890abcd')));
    assert.ok(legalHits.some((h) => h.content.includes('[REDACTED_API_KEY]')));

    // 隔离性：法务 Agent 查 kb_legal 不可能命中财务库内容
    const crossHits = await kbEngine.search({
      kbIds: ['kb_legal'],
      queryText: '预付款 CFO',
      topK: 3,
    });
    assert.ok(crossHits.every((h) => h.kbId === 'kb_legal'));
  });

  it('2. SkillRegistry 支持渐进式披露（ALWAYS 全文 vs ON_DEMAND 轻量目录）与 Markdown 解析', () => {
    const registry = new SkillRegistry();
    const parsed = registry.parseSkillMarkdown(
      'skill_contract_audit',
      [
        '---',
        'skillId: skill_contract_audit',
        'name: 合同违约条款审查',
        'summary: 核查合同违约金、管辖权与知识产权归属',
        'loadMode: ON_DEMAND',
        'triggerHints:',
        '  - 合同',
        '  - 违约金',
        'acceptanceChecklist:',
        '  - 已核对违约金上限',
        '  - 已核对争议管辖地',
        '---',
        '1. 逐条对照法务红线库核查违约金比例。',
      ].join('\n'),
    );
    registry.upsertSkill(parsed);

    const bundle = registry.buildProgressiveBundle([
      'skill_evidence_grounded_review', // ALWAYS
      'skill_contract_audit', // ON_DEMAND
    ]);
    assert.equal(bundle.alwaysOnInstructions.length, 1);
    assert.equal(bundle.alwaysOnInstructions[0].skillId, 'skill_evidence_grounded_review');
    assert.equal(bundle.onDemandCatalog.length, 1);
    assert.equal(bundle.onDemandCatalog[0].skillId, 'skill_contract_audit');
    assert.ok(!('instructionMarkdown' in bundle.onDemandCatalog[0]));
  });

  it('3. AgentMcpManager 严格按 Agent 隔离 MCP、执行白名单与只读策略、脱敏并去重', async () => {
    const mcp = new AgentMcpManager({ maxCallsPerScope: 3 });
    let invokeCount = 0;

    mcp.registerInProcessServer('mcp_crm', {
      listTools: async () => [
        { name: 'query_customer', description: '查询客户档案' },
        { name: 'delete_customer', description: '删除客户数据' },
      ],
      callTool: async (toolName, args) => {
        invokeCount += 1;
        return `tool=${toolName} args=${JSON.stringify(args)}`;
      },
    });

    const agentA = createDefaultAgentProfile({
      agentId: 'agent_a',
      name: '客服查询员',
      personaSystemPrompt: '只读查询客户信息',
      mcpServers: [
        {
          serverId: 'mcp_crm',
          name: 'CRM 只读服务',
          transport: 'http',
          endpointOrCommand: 'inproc://crm',
          readOnlyOnly: true,
        },
      ],
    });
    const agentB = createDefaultAgentProfile({
      agentId: 'agent_b',
      name: '无权限外部员',
      personaSystemPrompt: '无任何 MCP 权限',
      mcpServers: [],
    });

    // 发现阶段：readOnlyOnly=true 应自动过滤 delete_customer
    const discovered = await mcp.discoverToolsForAgent(agentA);
    assert.equal(discovered.tools.length, 1);
    assert.equal(discovered.tools[0].toolName, 'query_customer');

    // 越权阻断：agentB 未绑定 mcp_crm
    const denied = await mcp.callToolForAgent({
      profile: agentB,
      qualifiedName: 'mcp__mcp_crm__query_customer',
      args: { customerId: 'C1' },
      scopeKey: 'run1:agent_b',
    });
    assert.equal(denied.ok, false);
    assert.ok(denied.error?.includes('权限拒绝'));

    // 只读阻断：agentA 不能调 delete_customer
    const readOnlyDenied = await mcp.callToolForAgent({
      profile: agentA,
      qualifiedName: 'mcp__mcp_crm__delete_customer',
      args: { customerId: 'C1' },
      scopeKey: 'run1:agent_a',
    });
    assert.equal(readOnlyDenied.ok, false);
    assert.ok(readOnlyDenied.error?.includes('策略拒绝'));

    // 正常调用 + 入参脱敏 + 重复调用命中防死循环去重缓存
    const first = await mcp.callToolForAgent({
      profile: agentA,
      qualifiedName: 'mcp__mcp_crm__query_customer',
      args: { customerId: 'C1', token: 'sk-abc1234567890xyz' },
      scopeKey: 'run1:agent_a',
    });
    assert.equal(first.ok, true);
    assert.equal(first.deduplicated, false);
    assert.ok(first.content.includes('[REDACTED_API_KEY]'));

    const second = await mcp.callToolForAgent({
      profile: agentA,
      qualifiedName: 'mcp__mcp_crm__query_customer',
      args: { customerId: 'C1', token: 'sk-abc1234567890xyz' },
      scopeKey: 'run1:agent_a',
    });
    assert.equal(second.ok, true);
    assert.equal(second.deduplicated, true);
    assert.equal(invokeCount, 1);
  });

  it('4. AgentConfigStore 内置 6 个预设 Agent，支持自定义 Agent CRUD 与负向经验按 agentId 隔离', async () => {
    const store = new AgentConfigStore();
    assert.equal(store.listProfiles().length, 6);

    const custom = store.upsertProfile(
      createDefaultAgentProfile({
        agentId: 'agent_legal_custom',
        name: '法务审查员',
        personaSystemPrompt: '你是资深法务顾问',
        knowledgeBaseIds: ['kb_legal'],
        skillIds: ['skill_security_and_compliance'],
      }),
    );
    assert.equal(store.getProfile(custom.agentId)?.name, '法务审查员');
    assert.throws(() => store.deleteProfile('agent_pm'), /内置预设/);
    assert.equal(store.deleteProfile('agent_legal_custom'), true);

    const negRag = new NegativeExperienceRagEngine();
    negRag.ingestRejectionLesson(
      'SLOT_LEGAL' as WorkflowStageId,
      '合同审查必须核对违约金不得高于 20%',
      'agent_legal_custom',
    );
    negRag.ingestRejectionLesson(
      'SLOT_FINANCE' as WorkflowStageId,
      '预付款超 30% 需 CFO 签核',
      'agent_finance_custom',
    );

    const hits = await negRag.retrieveTopKSimilarLessons({
      agentId: 'agent_legal_custom',
      queryText: '违约金条款',
    });
    assert.equal(hits.length, 1);
    assert.ok(hits[0].desensitizedLesson.includes('20%'));
  });
});
