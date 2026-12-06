/**
 * @file pm-hub-coordination.spec.ts
 * @description PM 中心协调节点投影 (PmCoordinationLedger) 与 POST /api/pm/chat 全上下文问答/调度端到端测试。
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { IncomingMessage, ServerResponse } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { describe, it } from 'node:test';
import { WorkbenchHttpServer } from '../src/server/WorkbenchServer.ts';

async function dispatchHttp(
  server: WorkbenchHttpServer,
  method: string,
  url: string,
  body?: Record<string, unknown>,
  headers: Record<string, string> = {},
): Promise<{ readonly status: number; readonly json: Record<string, unknown> }> {
  const reqStream = new Readable({ read() {} });
  if (body !== undefined) {
    reqStream.push(JSON.stringify(body));
  }
  reqStream.push(null);

  const req = reqStream as unknown as IncomingMessage;
  req.method = method;
  req.url = url;
  req.headers = { ...headers };
  Object.defineProperty(req, 'socket', { value: { remoteAddress: '127.0.0.1' } });

  const chunks: Buffer[] = [];
  let statusCode = 200;

  const res = {
    writeHead(code: number): ServerResponse {
      statusCode = code;
      return this as unknown as ServerResponse;
    },
    end(chunk?: string | Buffer): void {
      if (chunk !== undefined) {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf-8') : chunk);
      }
    },
  } as unknown as ServerResponse;

  await server.handleHttpRequest(req, res);
  const raw = Buffer.concat(chunks).toString('utf-8');
  return {
    status: statusCode,
    json: raw ? (JSON.parse(raw) as Record<string, unknown>) : {},
  };
}

describe('PM Hub-and-Spoke 协作节点视图与全上下文对话接口', () => {
  it('1. GET /api/state 返回完整 pmCoordinationNodes，且 POST /api/pm/chat 支持全上下文问答与一句话分叉调度', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'agy-pm-hub-'));
    const prevAuthReq = process.env.AUTH_REQUIRED;
    try {
      process.env.AUTH_REQUIRED = 'false';
      const server = new WorkbenchHttpServer(0, {
        persistenceDir: path.join(tmpDir, 'persist'),
        sandboxRootDir: path.join(tmpDir, 'sb'),
      });
      await server.waitUntilReady();

      const stateRes = await dispatchHttp(server, 'GET', '/api/state', undefined, {
        'x-actor-id': 'user-admin-01',
      });
      assert.equal(stateRes.status, 200);
      const stateData = stateRes.json.data as {
        run: { runId: string; activeBranchId: string; branches: string[] };
        pmCoordinationNodes: Array<{ kind: string; fromRole: string; toRole: string }>;
        pmChatHistory: Array<{ sender: string; content: string }>;
      };

      assert.ok(stateData.pmCoordinationNodes.length >= 4, '应投影出立项、派单、回传与协商节点');
      assert.equal(stateData.pmCoordinationNodes[0]?.kind, 'PROPOSAL_INTAKE');
      assert.ok(
        stateData.pmCoordinationNodes.some(
          (n) => n.kind === 'DISPATCH' && n.fromRole === 'PM_AGENT',
        ),
        '应包含 PM 派单节点',
      );
      assert.ok(
        stateData.pmCoordinationNodes.some((n) => n.kind === 'FEEDBACK' && n.toRole === 'PM_AGENT'),
        '应包含下游向 PM 反馈问题的节点',
      );

      // 1) 向 PM 追问分歧与卡点
      const qaRes = await dispatchHttp(
        server,
        'POST',
        '/api/pm/chat',
        { runId: stateData.run.runId, message: '刚才为什么产生分歧？现在卡在哪？' },
        { 'x-actor-id': 'user-admin-01' },
      );
      assert.equal(qaRes.status, 200);
      const qaData = qaRes.json.data as {
        actionTaken: string;
        pmReply: { content: string; referencedNodeIds: string[] };
        dashboardState: { pmChatHistory: Array<{ sender: string }> };
      };
      assert.equal(qaData.actionTaken, 'NONE');
      assert.ok(qaData.pmReply.content.includes('分歧') || qaData.pmReply.content.includes('方案'));
      assert.equal(qaData.dashboardState.pmChatHistory.length, 2);

      // 2) 采纳方案一拍板，验证历史 HUMAN_DECISION 节点完整保留所选方案与未选方案的具体说明
      const approveRes = await dispatchHttp(
        server,
        'POST',
        '/api/pm/chat',
        { runId: stateData.run.runId, message: '采纳方案一通过' },
        { 'x-actor-id': 'user-admin-01' },
      );
      assert.equal(approveRes.status, 200);
      const approveData = approveRes.json.data as {
        actionTaken: string;
        dashboardState: {
          pmCoordinationNodes: Array<{
            kind: string;
            chosenOptionTitle?: string;
            chosenOptionDetail?: string;
            alternativeOptionDetail?: string;
          }>;
        };
      };
      assert.equal(approveData.actionTaken, 'GATE_DECISION');
      const decisionNode = approveData.dashboardState.pmCoordinationNodes.find(
        (n) => n.kind === 'HUMAN_DECISION',
      );
      assert.ok(decisionNode, '应记录 HUMAN_DECISION 历史节点');
      assert.equal(decisionNode.chosenOptionTitle, '已采纳 · 方案一');
      assert.ok(
        (decisionNode.chosenOptionDetail?.length ?? 0) > 10,
        '历史决策节点应保留所选方案的具体描述',
      );
      assert.ok(
        (decisionNode.alternativeOptionDetail?.length ?? 0) > 10,
        '历史决策节点应保留未选方案对照',
      );

      // 3) 一句话指挥 PM 找 PD 调整方案并分叉新分支
      const dispatchRes = await dispatchHttp(
        server,
        'POST',
        '/api/pm/chat',
        {
          runId: stateData.run.runId,
          message: '让 PD 把弹窗改成双栏折叠侧边抽屉重新设计',
        },
        { 'x-actor-id': 'user-admin-01' },
      );
      assert.equal(dispatchRes.status, 200);
      const dispatchData = dispatchRes.json.data as {
        actionTaken: string;
        dashboardState: {
          run: { activeBranchId: string; branches: string[] };
          pmChatHistory: Array<{ sender: string }>;
        };
      };
      assert.equal(dispatchData.actionTaken, 'DISPATCH_ROLLBACK');
      assert.ok(dispatchData.dashboardState.run.branches.length >= 2, '应分叉出新版本分支');
      assert.notEqual(dispatchData.dashboardState.run.activeBranchId, stateData.run.activeBranchId);
      assert.equal(dispatchData.dashboardState.pmChatHistory.length, 6);
    } finally {
      if (prevAuthReq === undefined) {
        delete process.env.AUTH_REQUIRED;
      } else {
        process.env.AUTH_REQUIRED = prevAuthReq;
      }
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
