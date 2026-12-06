/**
 * @file team-and-agent-dialogue.spec.ts
 * @description 验证多 Team 成员按归属过滤项目，以及总控派单 + Agent↔AI 真实对话历史采集与导出。
 */

import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';

import { ProjectProposalContract } from '../src/domain/contracts.ts';
import { WorkflowOrchestratorFacade } from '../src/engine/WorkflowOrchestratorFacade.ts';

describe('Team 归属隔离与 Agent 全环节对话历史', () => {
  it('不同 Team 成员仅看到自己 Team 的项目，管理员看到全部 Team，且对话流包含派单与 AI 问答', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentic-sdlc-team-'));
    try {
      const orchestrator = new WorkflowOrchestratorFacade({
        persistenceDir: tempDir,
        sandboxRootDir: path.join(tempDir, 'sandbox'),
      });

      const coreRun = await orchestrator.startProposalWorkflow({
        proposal: new ProjectProposalContract({
          proposalId: 'PROP-CORE-1',
          title: '核心平台工单协作升级',
          summary: '核心研发 Team 的协同项目',
          requirements: { REQ_CORE: '实现统一权限工单流转' },
          involvesDatabaseMigration: false,
          involvesPermissionOrPayment: false,
        }),
        initiatorActor: '陈工 (PM)',
        initiatorUserId: 'user-pm-01',
        teamId: 'team-core-platform',
        teamName: '核心产品与协同研发 Team',
      });

      const finRun = await orchestrator.startProposalWorkflow({
        proposal: new ProjectProposalContract({
          proposalId: 'PROP-FIN-1',
          title: '多币种跨境结算对账中心',
          summary: '金融清分 Team 的资金项目',
          requirements: { REQ_FX: '实现多币种日终清分对账' },
          involvesDatabaseMigration: false,
          involvesPermissionOrPayment: false,
        }),
        initiatorActor: '林敏 (金融PM)',
        initiatorUserId: 'user-fin-pm-01',
        teamId: 'team-fintech',
        teamName: '金融清分与结算 Team',
      });

      // 1. 核心研发 Team 成员只看到核心研发项目
      const coreDash = orchestrator.buildWorkbenchDashboardState(undefined, 'user-pm-01') as {
        allRunsList: Array<{ runId: string; teamId: string }>;
        run: { runId: string; teamId: string };
      };
      assert.equal(coreDash.allRunsList.length, 1);
      assert.equal(coreDash.allRunsList[0].runId, coreRun.runId);
      assert.equal(coreDash.run.teamId, 'team-core-platform');

      // 2. 金融 Team 成员只看到金融项目
      const finDash = orchestrator.buildWorkbenchDashboardState(undefined, 'user-fin-eng-01') as {
        allRunsList: Array<{ runId: string; teamId: string }>;
        run: { runId: string; teamId: string };
        agentDialogueThreads: Array<{
          stageId: string;
          messages: Array<{ kind: string; rawPayload?: string }>;
        }>;
      };
      assert.equal(finDash.allRunsList.length, 1);
      assert.equal(finDash.allRunsList[0].runId, finRun.runId);
      assert.equal(finDash.run.teamId, 'team-fintech');

      // 3. 管理员可以看到全部两个 Team 的项目
      const adminDash = orchestrator.buildWorkbenchDashboardState(undefined, 'user-admin-01') as {
        allRunsList: Array<{ runId: string; teamId: string }>;
      };
      assert.equal(adminDash.allRunsList.length, 2);

      // 4. 验证 Stage 1 对话线程包含真实总控派单、Agent 问 AI (含 Prompt)、AI 回复、提交交付物
      const stage1Thread = finDash.agentDialogueThreads.find((t) => t.stageId === 'STAGE_1_PM');
      assert.ok(stage1Thread);
      const kinds = stage1Thread.messages.map((m) => m.kind);
      assert.ok(kinds.includes('SUPERVISOR_DISPATCH'), '应包含总控派单消息');
      assert.ok(kinds.includes('AGENT_TO_AI'), '应包含角色 Agent 向 AI 提问');
      assert.ok(kinds.includes('AI_TO_AGENT'), '应包含 AI 模型回复');
      assert.ok(kinds.includes('DELIVERABLE_SUBMIT'), '应包含交付物提交卡片');
      const askMsg = stage1Thread.messages.find((m) => m.kind === 'AGENT_TO_AI');
      assert.ok(askMsg?.rawPayload?.includes('System Prompt'), '应真实采集发给 AI 的 Prompt');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });

  it('通用非研发工作流蓝图可独立运行、按 Team 隔离并采集 Agent↔AI 对话记录，且运行时网关配置可动态更新与脱敏', async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agentic-sdlc-general-'));
    try {
      const orchestrator = new WorkflowOrchestratorFacade({
        persistenceDir: tempDir,
        sandboxRootDir: path.join(tempDir, 'sandbox'),
      });

      const generalRun = await orchestrator.startBlueprintWorkflow({
        blueprintId: 'general_project_delivery',
        proposal: new ProjectProposalContract({
          proposalId: 'PROP-GEN-1',
          title: 'Q3 旗舰新品整合营销方案',
          summary: '跨部门非研发项目：调研洞察 -> 联合策划 -> 执行包产出 -> 合规把关',
          requirements: {
            OBJ_RESEARCH: '梳理受众痛点与竞品差异化机会',
            OBJ_PLAN: '制定四周宣发节奏与预算分配',
          },
          involvesDatabaseMigration: false,
          involvesPermissionOrPayment: false,
        }),
        initiatorActor: '王总管 (项目管理员)',
        initiatorUserId: 'user-admin-01',
        teamId: 'team-growth-bi',
        teamName: '商业智能与增长 Team',
      });

      // 1. 金融 Team 用户不可见商业增长 Team 的通用项目
      const finDash = orchestrator.buildWorkbenchDashboardState(undefined, 'user-fin-pm-01') as {
        hasActiveRun: boolean;
        allRunsList: Array<{ runId: string }>;
      };
      assert.equal(finDash.allRunsList.length, 0);
      assert.equal(finDash.hasActiveRun, false);

      // 2. 管理员可见该通用项目并包含 NODE_RESEARCH -> NODE_STRATEGY 对话记录
      const adminDash = orchestrator.buildWorkbenchDashboardState(
        generalRun.runId,
        'user-admin-01',
      ) as {
        run: { teamId: string; teamName: string };
        agentDialogueThreads: Array<{
          stageId: string;
          messages: Array<{ kind: string; rawPayload?: string }>;
        }>;
      };
      assert.equal(adminDash.run.teamId, 'team-growth-bi');
      const researchThread = adminDash.agentDialogueThreads.find(
        (t) => t.stageId === 'NODE_RESEARCH',
      );
      assert.ok(researchThread, '应包含通用流程调研槽位对话线程');
      const rKinds = researchThread.messages.map((m) => m.kind);
      assert.ok(rKinds.includes('SUPERVISOR_DISPATCH'));
      assert.ok(rKinds.includes('AGENT_TO_AI'));
      assert.ok(rKinds.includes('AI_TO_AGENT'));
      assert.ok(rKinds.includes('DELIVERABLE_SUBMIT'));
      const askMsg = researchThread.messages.find((m) => m.kind === 'AGENT_TO_AI');
      assert.ok(askMsg?.rawPayload?.includes('[System Prompt]'));

      // 3. 验证运行时 LLM 网关配置与 API Key 脱敏
      const gwStatus = orchestrator.modelRouter.configureRuntimeGateway({
        liveHttpEnabled: true,
        baseUrl: 'https://api.example-llm.local/v1',
        apiKey: 'sk-live-secret-9876543210',
        highReasoningModel: 'gpt-4o',
        supportsJsonSchema: false,
      });
      assert.equal(gwStatus.liveHttpEnabled, true);
      assert.equal(gwStatus.baseUrl, 'https://api.example-llm.local');
      assert.equal(gwStatus.highReasoningModel, 'gpt-4o');
      assert.equal(gwStatus.hasApiKey, true);
      assert.ok(!gwStatus.maskedApiKey.includes('9876543210'), '返回给前端的状态禁止泄露明文 Key');
      assert.ok(gwStatus.maskedApiKey.includes('***'), 'maskedApiKey 应带掩码');
      assert.equal(gwStatus.supportsJsonSchema, false);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
