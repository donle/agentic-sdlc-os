/**
 * @file agent-playground-and-api.spec.ts
 * @description Phase 5 验收测试：
 * 1. 单 Agent 独立 Playground 试跑、Eval 上岗评测与驳回教训一键反哺 Skill；
 * 2. 持久化落盘与重启恢复（AgentProfile / KB / Skill / WorkflowBlueprint / EvalReport 零丢失）；
 * 3. 进程内 HTTP REST API 全链路验证（创建 KB + 导入文档 → 创建 Skill → 创建 Agent → Playground 试跑 →
 *    Eval 评测 → 创建含空位蓝图 → 装配槽位 → 启动自定义工作流）。
 */

import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import type * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import { describe, it } from 'node:test';

import { WorkflowStageId } from '../src/domain/enums.ts';
import { WorkflowOrchestratorFacade } from '../src/engine/WorkflowOrchestratorFacade.ts';
import { WorkbenchHttpServer } from '../src/server/WorkbenchServer.ts';

async function invokeInProcessHttp(
  server: WorkbenchHttpServer,
  params: {
    method: string;
    url: string;
    body?: Record<string, unknown>;
    headers?: Record<string, string>;
  },
): Promise<{ status: number; json: Record<string, unknown> }> {
  const payload = params.body ? JSON.stringify(params.body) : '';
  const req = Readable.from(
    payload ? [Buffer.from(payload, 'utf-8')] : [],
  ) as unknown as http.IncomingMessage;
  req.method = params.method;
  req.url = params.url;
  req.headers = {
    'content-type': 'application/json',
    'x-actor-id': 'user-admin-01',
    ...(params.headers ?? {}),
  };

  let status = 200;
  let responseBody = '';
  const res = {
    writeHead(code: number) {
      status = code;
      return this;
    },
    end(chunk?: string | Buffer) {
      if (chunk) {
        responseBody += chunk.toString();
      }
      return this;
    },
  } as unknown as http.ServerResponse;

  await server.handleHttpRequest(req, res);
  return {
    status,
    json: responseBody ? (JSON.parse(responseBody) as Record<string, unknown>) : {},
  };
}

describe('Phase 5 — 单 Agent Playground/Eval、驳回反哺 Skill、持久化与 HTTP API 测试', () => {
  it('1. 完整 HTTP API 闭环（KB → Skill → Agent → Playground → Eval → 空位蓝图 → 装配 → 启动）+ 重启恢复', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sdlc-phase5-'));
    const prevAuthDisabled = process.env.AUTH_DISABLED;
    process.env.AUTH_DISABLED = 'true';

    try {
      const server = new WorkbenchHttpServer(0, {
        persistenceDir: path.join(tmpDir, 'data'),
        sandboxRootDir: path.join(tmpDir, 'sandbox'),
      });
      await server.waitUntilReady();

      // 1) 创建知识库并导入文档
      const kbRes = await invokeInProcessHttp(server, {
        method: 'POST',
        url: '/api/knowledge-bases',
        body: { kbId: 'kb_hr_policy', name: '人力招聘制度库', description: '岗位定级与背调规范' },
      });
      assert.equal(kbRes.status, 200);

      const docRes = await invokeInProcessHttp(server, {
        method: 'POST',
        url: '/api/knowledge-bases/kb_hr_policy/documents',
        body: {
          title: '技术岗定级标准',
          content: '# P7 资深工程师\n须具备独立架构设计能力与 5 年以上核心系统经验。',
          tags: ['hr', 'leveling'],
        },
      });
      assert.equal(docRes.status, 200);

      // 2) 创建渐进式 Skill
      const skillRes = await invokeInProcessHttp(server, {
        method: 'POST',
        url: '/api/skills',
        body: {
          skillId: 'skill_resume_screen',
          name: '简历定级初筛',
          summary: '对照岗位定级标准评估候选人匹配度',
          loadMode: 'ON_DEMAND',
          triggerHints: ['简历', '定级', '招聘'],
          instructionMarkdown: '逐项对照技术岗定级标准给出建议职级与面试问题。',
          acceptanceChecklist: ['明确给出建议职级', '无 TBD 占位词'],
        },
      });
      assert.equal(skillRes.status, 200);

      // 3) 创建独立 Agent（绑定上面的 KB + Skill + 上岗评测用例）
      const agentRes = await invokeInProcessHttp(server, {
        method: 'POST',
        url: '/api/agents',
        body: {
          agentId: 'agent_hr_screener',
          name: '资深招聘初筛官',
          personaSystemPrompt: '你是一名严格遵循企业定级标准的招聘专家。',
          knowledgeBaseIds: ['kb_hr_policy'],
          skillIds: ['skill_resume_screen'],
          evalCases: [
            {
              caseId: 'eval_p7',
              name: 'P7 候选人评估',
              inputTitle: '评估后端架构候选人简历',
              inputSummary: '6年核心分布式系统与架构经验',
              requirements: { REQ_LEVEL: '给出 P7 职级匹配结论' },
              forbiddenTerms: ['TBD'],
            },
          ],
        },
      });
      assert.equal(agentRes.status, 200);

      // 4) 单 Agent Playground 独立试跑（验证命中知识库与 Trace 返回）
      const pgRes = await invokeInProcessHttp(server, {
        method: 'POST',
        url: '/api/agents/agent_hr_screener/playground',
        body: {
          title: '简历定级试跑',
          summary: '评估 P7 资深工程师候选人',
          requirements: { REQ_1: '输出定级建议' },
        },
      });
      assert.equal(pgRes.status, 200);
      const pgData = pgRes.json.data as { ok: boolean; kbHitsCount: number; trace: unknown[] };
      assert.equal(pgData.ok, true);
      assert.ok(pgData.kbHitsCount >= 1);
      assert.ok(pgData.trace.length >= 1);

      // 5) 运行上岗评测 Eval 并晋升 READY
      const evalRes = await invokeInProcessHttp(server, {
        method: 'POST',
        url: '/api/agents/agent_hr_screener/eval',
        body: {},
      });
      assert.equal(evalRes.status, 200);
      const evalData = evalRes.json.data as { passRate: number; readyRecommended: boolean };
      assert.equal(evalData.passRate, 1);
      assert.equal(evalData.readyRecommended, true);

      const statusRes = await invokeInProcessHttp(server, {
        method: 'POST',
        url: '/api/agents/agent_hr_screener/status',
        body: { status: 'READY' },
      });
      assert.equal(statusRes.status, 200);

      // 6) 模拟驳回反哺 Skill 建议与一键固化
      server
        .getOrchestrator()
        .auditLedger.registerRejectionLesson(
          'SLOT_SCREEN' as WorkflowStageId,
          '必须核验候选人学历与背调风险点',
          'agent_hr_screener',
        );
      const suggRes = await invokeInProcessHttp(server, {
        method: 'GET',
        url: '/api/agents/agent_hr_screener/skill-suggestions',
      });
      assert.equal(suggRes.status, 200);
      assert.equal((suggRes.json.data as { lessonCount: number }).lessonCount, 1);

      const applyRes = await invokeInProcessHttp(server, {
        method: 'POST',
        url: '/api/agents/agent_hr_screener/apply-skill-refinement',
        body: { skillId: 'skill_resume_screen' },
      });
      assert.equal(applyRes.status, 200);
      const refinedSkill = (applyRes.json.data as { skill: { instructionMarkdown: string } }).skill;
      assert.ok(refinedSkill.instructionMarkdown.includes('背调风险点'));

      // 7) 创建含空位的自定义工作流蓝图 → 装配 Agent → 启动执行
      const wfRes = await invokeInProcessHttp(server, {
        method: 'POST',
        url: '/api/workflows',
        body: {
          blueprintId: 'wf_hr_hiring',
          name: '招聘筛选流',
          description: '先留空位再装配招聘初筛官',
          nodes: [
            {
              nodeId: 'SLOT_SCREEN',
              slotName: '简历初筛岗',
              responsibilityPrompt: '评估候选人与定级匹配度',
              boundAgentId: null,
              gatePolicy: {
                mode: 'RISK_BASED',
                lowRiskAction: 'AUTO_PASS_WITH_AUDIT',
                highRiskAction: 'BLOCK_FOR_HUMAN',
                ownerRole: 'HRBP',
              },
            },
          ],
          edges: [],
        },
      });
      assert.equal(wfRes.status, 200);

      // 装配槽位
      const bindRes = await invokeInProcessHttp(server, {
        method: 'PUT',
        url: '/api/workflows/wf_hr_hiring/bindings',
        body: { slotBindings: { SLOT_SCREEN: 'agent_hr_screener' } },
      });
      assert.equal(bindRes.status, 200);
      assert.equal(
        (bindRes.json.data as { blueprint: { status: string } }).blueprint.status,
        'READY',
      );

      // 启动自定义工作流
      const startRes = await invokeInProcessHttp(server, {
        method: 'POST',
        url: '/api/workflows/wf_hr_hiring/start',
        body: {
          title: '2026 秋招架构师筛选',
          summary: '筛选具备分布式架构经验的候选人',
          requirements: { REQ_ARCH: '评估架构设计深度' },
        },
      });
      assert.equal(startRes.status, 200);
      const startedRun = (startRes.json.data as { run: { status: string } }).run;
      assert.equal(startedRun.status, 'COMPLETED');

      // 8) 持久化恢复验证：新建 Orchestrator 实例从同目录恢复全部自定义资产
      const restoredFacade = new WorkflowOrchestratorFacade({
        persistenceDir: path.join(tmpDir, 'data'),
        sandboxRootDir: path.join(tmpDir, 'sandbox'),
      });
      const restoreOutcome = restoredFacade.restoreFromPersistence();
      assert.equal(restoreOutcome.restored, true);
      assert.ok(restoredFacade.agentConfigStore.getProfile('agent_hr_screener'));
      assert.ok(restoredFacade.kbEngine.getKnowledgeBase('kb_hr_policy'));
      assert.ok(restoredFacade.skillRegistry.getSkill('skill_resume_screen'));
      assert.ok(restoredFacade.blueprintStore.getBlueprint('wf_hr_hiring'));
      assert.ok(restoredFacade.playgroundService.getLatestEvalReport('agent_hr_screener'));
    } finally {
      if (prevAuthDisabled === undefined) {
        delete process.env.AUTH_DISABLED;
      } else {
        process.env.AUTH_DISABLED = prevAuthDisabled;
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
