/**
 * @file public-showcase.spec.ts
 * @description 匿名落地页演示接口的隐私边界：
 * - 只返回白名单字段，不泄露花名册 / 全量项目 / 评论 / 拍板 / 对话 / 部署路径；
 * - 只展示内置播种的演示运行，不把真实用户项目暴露给未登录访客。
 */

import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';

import { WorkbenchHttpServer } from '../src/server/WorkbenchServer.ts';
import { projectPublicShowcaseDashboard } from '../src/server/PublicShowcaseProjection.ts';

const FORBIDDEN_KEYS = [
  'rbacContext',
  'roster',
  'allRunsList',
  'availableTeams',
  'teamComments',
  'humanDecisions',
  'pmChatHistory',
  'agentDialogueThreads',
  'negotiationLogs',
  'auditTimeline',
  'retrospectiveReport',
  'agentProfiles',
  'workflowBlueprints',
  'skillCatalog',
  'knowledgeBases',
  'worktreePath',
  'latestTestCommandOutput',
];

describe('公开演示接口 — 匿名数据边界', () => {
  it('1. 白名单投影会剔除管理员上下文、全量集合与部署路径', () => {
    const projected = projectPublicShowcaseDashboard({
      hasActiveRun: true,
      stagePipelineOrder: ['STAGE_1_PM'],
      rbacContext: { currentUser: { userId: 'user-admin-01', permissions: ['ALL'] } },
      allRunsList: [{ runId: 'REAL-RUN', title: '真实客户项目' }],
      teamComments: [{ content: '内部评论' }],
      humanDecisions: [{ comment: '内部拍板' }],
      pmChatHistory: [{ content: '内部对话' }],
      sandboxWorkspaceSummary: {
        activeWorktreeBranch: 'branch-v1-main',
        worktreePath: '/Users/someone/private/worktree',
        latestTestCommandOutput: 'SECRET=1',
        generatedFiles: [],
      },
      run: {
        runId: 'DEMO-RUN',
        title: '演示项目',
        summary: '演示摘要',
        initiatorActor: '演示 PM',
        activeBranchId: 'branch-v1-main',
        status: 'PAUSED_AT_HUMAN_GATE',
        currentStageId: 'STAGE_1_PM',
        currentStageIndex: 0,
        branches: ['branch-v1-main'],
        requirementDescriptions: { REQ_A: '演示需求' },
        snapshots: [
          {
            snapshotId: 'SNAP-1',
            stageId: 'STAGE_1_PM',
            state: 'PENDING_HUMAN_GATE',
            artifactSummary: '演示交付',
            artifactDetails: { summary: '演示交付' },
          },
        ],
      },
    });
    assert.ok(projected);
    const serialized = JSON.stringify(projected);
    for (const key of FORBIDDEN_KEYS) {
      assert.equal(serialized.includes(`"${key}"`), false, `公开投影不应包含敏感字段 ${key}`);
    }
    assert.deepEqual(Object.keys(projected ?? {}).sort(), [
      'hasActiveRun',
      'notifications',
      'pmCoordinationNodes',
      'run',
      'sandboxWorkspaceSummary',
      'stagePipelineOrder',
    ]);
  });

  it('2. 真实 HTTP 响应只包含内置演示运行的脱敏看板与可预览交付', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'public-showcase-'));
    const workbench = new WorkbenchHttpServer(0, {
      persistenceDir: path.join(tmpDir, 'persist'),
      sandboxRootDir: path.join(tmpDir, 'sandbox'),
    });
    const server = await workbench.start();
    try {
      const addr = server.address();
      assert.ok(addr && typeof addr === 'object');
      const response = await fetch(`http://127.0.0.1:${addr.port}/api/public/showcase`);
      assert.equal(response.status, 200);
      const json = (await response.json()) as {
        ok: boolean;
        data: {
          title: string;
          designHtml: string | null;
          codeText: string | null;
          dashboard: Record<string, unknown> | null;
        };
      };
      assert.equal(json.ok, true);
      assert.ok(json.data.dashboard, '应返回可展示的演示看板');
      const serialized = JSON.stringify(json.data);
      for (const key of FORBIDDEN_KEYS) {
        assert.equal(serialized.includes(`"${key}"`), false, `匿名响应不应包含敏感字段 ${key}`);
      }
      assert.ok(json.data.designHtml || json.data.codeText, '演示应至少有一种可预览实物');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
