/**
 * @file custom-dag-workflow-assembly.spec.ts
 * @description Phase 4 验收测试：
 * 1. 先定义含 4 个空位槽位（1 统筹 → 2 并行审查 → 1 终审 + LOOP_BACK 自动打回边）的工作流蓝图并保存为 DRAFT；
 * 2. 未装配空位时启动工作流被明确阻断并列出空位；
 * 3. 为 4 个槽位分别配置并绑定独立 Agent（各自拥有专属 KB / Skill）；
 * 4. 启动运行验证：并行节点并发执行 → 终审首次返回 passed=false 自动触发 LOOP_BACK 分叉回退重做 → 第二次通过 → 人工门禁签核完成；
 * 5. 验证人工驳回时负向经验自动携带 agentId 沉淀。
 */

import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';

import { createDefaultAgentProfile } from '../src/domain/agentProfile.ts';
import { ProjectProposalContract } from '../src/domain/contracts.ts';
import { DecisionVerdict } from '../src/domain/enums.ts';
import type { WorkflowBlueprint } from '../src/domain/workflowBlueprint.ts';
import { WorkflowOrchestratorFacade } from '../src/engine/WorkflowOrchestratorFacade.ts';

describe('Phase 4 — 自定义工作流留空定义、模块化装配与真 DAG 并行/打回编排测试', () => {
  it('1. 完整端到端：留空草稿 → 空位拦截 → 独立 Agent 装配 → 并行扇出执行 → 自动打回闭环 → 人工门禁放行', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-phase4-'));
    try {
      const facade = new WorkflowOrchestratorFacade({
        persistenceDir: path.join(tmpDir, 'data'),
        sandboxRootDir: path.join(tmpDir, 'sandbox'),
      });

      // ① 先建 4 槽位蓝图并全部留空（boundAgentId: null）
      const riskGate = {
        mode: 'RISK_BASED' as const,
        lowRiskAction: 'AUTO_PASS_WITH_AUDIT' as const,
        highRiskAction: 'BLOCK_FOR_HUMAN' as const,
        ownerRole: '业务负责人',
      };
      const forceGate = {
        mode: 'FORCE_HUMAN_GATE' as const,
        lowRiskAction: 'BLOCK_FOR_HUMAN' as const,
        highRiskAction: 'BLOCK_FOR_HUMAN' as const,
        ownerRole: '法务总监',
      };

      const draftBlueprint: WorkflowBlueprint = {
        blueprintId: 'wf_contract_custom_v1',
        name: '企业采购合同协同审查流',
        description: '合同拆解 → 法务/财务并行审查 → 终审汇总（不通过自动打回法务）',
        version: 1,
        status: 'DRAFT',
        guardrails: {
          maxNegotiationTurns: 2,
          maxExecutionRetries: 2,
          tokenBudgetLimit: 100000,
          enableSemanticCache: false,
          enableFalseConsensusDiffGuard: true,
          highRiskScoreThreshold: 60,
        },
        nodes: [
          {
            nodeId: 'SLOT_INTAKE',
            slotName: '合同拆解员',
            responsibilityPrompt: '拆解核心条款与风险点',
            boundAgentId: null,
            gatePolicy: riskGate,
          },
          {
            nodeId: 'SLOT_LEGAL',
            slotName: '法务审查官',
            responsibilityPrompt: '依据法务红线库核查违约责任',
            boundAgentId: null,
            gatePolicy: riskGate,
          },
          {
            nodeId: 'SLOT_FINANCE',
            slotName: '财务核对官',
            responsibilityPrompt: '核查付款比例与税率',
            boundAgentId: null,
            gatePolicy: riskGate,
          },
          {
            nodeId: 'SLOT_FINAL',
            slotName: '终审汇总官',
            responsibilityPrompt: '汇总法务与财务结论并出具终审报告',
            boundAgentId: null,
            gatePolicy: forceGate,
          },
        ],
        edges: [
          { edgeId: 'e1', fromNodeId: 'SLOT_INTAKE', toNodeId: 'SLOT_LEGAL', kind: 'DELEGATE' },
          { edgeId: 'e2', fromNodeId: 'SLOT_INTAKE', toNodeId: 'SLOT_FINANCE', kind: 'DELEGATE' },
          { edgeId: 'e3', fromNodeId: 'SLOT_LEGAL', toNodeId: 'SLOT_FINAL', kind: 'SEQUENCE' },
          { edgeId: 'e4', fromNodeId: 'SLOT_FINANCE', toNodeId: 'SLOT_FINAL', kind: 'SEQUENCE' },
          {
            edgeId: 'e5',
            fromNodeId: 'SLOT_FINAL',
            toNodeId: 'SLOT_LEGAL',
            kind: 'LOOP_BACK',
            maxLoops: 1,
            conditionExpr: 'artifact.passed == false',
          },
        ],
        createdAtIso: new Date().toISOString(),
        updatedAtIso: new Date().toISOString(),
      };

      const savedDraft = facade.blueprintStore.upsertBlueprint(draftBlueprint);
      assert.equal(savedDraft.status, 'DRAFT');

      const proposal = new ProjectProposalContract({
        proposalId: 'PROP-CT-01',
        title: '云算力采购年度框架合同',
        summary: '审查违约金、预付款比例与 SLA 赔偿条款',
        requirements: {
          REQ_PENALTY: '核查违约金不超过合同总额 20%',
          REQ_PREPAY: '核查预付款不超过 30%',
        },
      });

      // ② 未装配空位时启动应被阻断
      await assert.rejects(
        () =>
          facade.startBlueprintWorkflow({
            blueprintId: 'wf_contract_custom_v1',
            proposal,
            initiatorActor: '王总管',
          }),
        /未装配/,
      );

      // ③ 分别为各岗位配置专属知识库和独立 Agent，并装配入槽位
      facade.kbEngine.createKnowledgeBase({ kbId: 'kb_legal_p4', name: '法务制度库' });
      facade.kbEngine.ingestDocument({
        kbId: 'kb_legal_p4',
        title: '违约金规范',
        content: '违约金不得高于 20%。',
      });

      for (const def of [
        { id: 'ag_intake', name: '合同拆解 Agent', kb: [] as string[] },
        { id: 'ag_legal', name: '法务审查 Agent', kb: ['kb_legal_p4'] },
        { id: 'ag_finance', name: '财务审核 Agent', kb: [] as string[] },
        { id: 'ag_final', name: '终审汇总 Agent', kb: [] as string[] },
      ]) {
        facade.agentConfigStore.upsertProfile(
          createDefaultAgentProfile({
            agentId: def.id,
            name: def.name,
            personaSystemPrompt: `你是${def.name}`,
            knowledgeBaseIds: def.kb,
            skillIds: ['skill_evidence_grounded_review'],
            status: 'READY',
            runtime: { type: 'builtin', maxReActSteps: 4, enableIndependentCritique: false },
          }),
        );
      }

      const boundBp = facade.blueprintStore.bindSlots({
        blueprintId: 'wf_contract_custom_v1',
        slotBindings: {
          SLOT_INTAKE: 'ag_intake',
          SLOT_LEGAL: 'ag_legal',
          SLOT_FINANCE: 'ag_finance',
          SLOT_FINAL: 'ag_final',
        },
      });
      assert.equal(boundBp.status, 'READY');

      // 注入可控 Mock 传输：终审第 1 次返回 passed=false（触发 LOOP_BACK 自动打回 SLOT_LEGAL），第 2 次返回 passed=true
      let finalCallCount = 0;
      const executionLog: string[] = [];
      facade.modelRouter.setHttpTransport(async (_url, payload) => {
        const userText = payload.messages[1]?.content ?? '';
        const slotMatch = userText.match(/"slotId":"([^"]+)"/);
        const slotId = slotMatch ? slotMatch[1] : 'UNKNOWN';
        executionLog.push(slotId);

        let passed = true;
        let summary = `[${slotId}] 已完成审查`;
        if (slotId === 'SLOT_FINAL') {
          finalCallCount += 1;
          if (finalCallCount === 1) {
            passed = false;
            summary = '法务条款缺少违约金封顶修订建议，打回法务补充';
          } else {
            passed = true;
            summary = '法务已补充违约金封顶条款，终审通过等待法务总监签核';
          }
        }

        return {
          id: `mock-${executionLog.length}`,
          model: payload.model,
          choices: [
            {
              message: {
                role: 'assistant',
                content: JSON.stringify({
                  summary,
                  coreRequirementIds: ['REQ_PENALTY', 'REQ_PREPAY'],
                  passed,
                  declaredRiskLevel: 'LOW',
                  riskFlags: [],
                }),
              },
            },
          ],
          usage: { prompt_tokens: 100, completion_tokens: 50, total_tokens: 150 },
        };
      });

      // ④ 启动运行：INTAKE → (LEGAL + FINANCE 并行) → FINAL(打回 LEGAL) → LEGAL(新分支) → FINAL(人工门禁暂停)
      const runState = await facade.startBlueprintWorkflow({
        blueprintId: 'wf_contract_custom_v1',
        proposal,
        initiatorActor: '王总管',
        initiatorUserId: 'user-admin-01',
      });

      assert.equal(runState.getStatus(), 'PAUSED_AT_HUMAN_GATE');
      assert.equal(finalCallCount, 2, '终审应在第 1 次打回法务后第 2 次重新执行');
      assert.ok(runState.getBranches().length >= 2, 'LOOP_BACK 应触发 DAG 分叉创建新分支');
      assert.equal(executionLog[0], 'SLOT_INTAKE');
      // 第二批应包含并行执行的 LEGAL 和 FINANCE
      assert.deepEqual(executionLog.slice(1, 3).sort(), ['SLOT_FINANCE', 'SLOT_LEGAL']);

      // ⑤ 人工审批通过终审强制门禁 → 整条自定义工作流 COMPLETED
      const pendingSnap = runState
        .getActiveBranchSnapshots()
        .find((s) => s.stageId === ('SLOT_FINAL' as never));
      assert.ok(pendingSnap);

      await facade.submitHumanGateDecision({
        runId: runState.runId,
        snapshotId: pendingSnap!.snapshotId,
        reviewerActor: '王总管',
        actorUserId: 'user-admin-01',
        verdict: DecisionVerdict.APPROVE,
        comment: '终审意见完整，准予签署',
      });
      assert.equal(runState.getStatus(), 'COMPLETED');

      // 验证打回教训已按 ag_legal 沉淀到负向经验库
      const legalLessons = await facade.auditLedger.ragEngine.retrieveTopKSimilarLessons({
        agentId: 'ag_legal',
        queryText: '违约金封顶',
      });
      assert.ok(legalLessons.length >= 1);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
