/**
 * @file project-model.spec.ts
 * @description P0-2：管理员创建 AgentTeam / Project，项目内 Agent 配置独立；
 * 普通成员不能创建项目，只能看到本 Team 的项目。
 */

import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, it } from 'node:test';

import { WorkbenchHttpServer } from '../src/server/WorkbenchServer.ts';

interface LoginResult {
  cookie: string;
  userId: string;
}

async function login(
  baseUrl: string,
  username: string,
  password: string,
  newPassword?: string,
): Promise<LoginResult> {
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(loginRes.status, 200, `login ${username}`);
  const cookie = String(loginRes.headers.get('set-cookie') ?? '').match(/sdlc_session=[^;]+/)?.[0];
  assert.ok(cookie, '应返回会话 Cookie');
  const loginJson = (await loginRes.json()) as { data: { user: { userId: string } } };
  if (newPassword) {
    const pwdRes = await fetch(`${baseUrl}/api/auth/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({ oldPassword: password, newPassword }),
    });
    assert.equal(pwdRes.status, 200, `change password ${username}`);
  }
  return { cookie, userId: loginJson.data.user.userId };
}

describe('P0-2 — 项目级 Agent 团队与项目隔离', () => {
  let server: WorkbenchHttpServer | null = null;
  let httpServer: import('node:http').Server | null = null;
  let tmpDir = '';

  afterEach(async () => {
    if (httpServer) {
      await new Promise<void>((resolve) => httpServer?.close(() => resolve()));
      httpServer = null;
    }
    server = null;
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
      tmpDir = '';
    }
  });

  it('管理员建团队/项目，项目 Agent 配置独立；成员不能创建项目', async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'project-model-'));
    server = new WorkbenchHttpServer(0, {
      persistenceDir: path.join(tmpDir, 'persist'),
      sandboxRootDir: path.join(tmpDir, 'sandbox'),
    });
    httpServer = await server.start();
    const addr = httpServer.address();
    assert.ok(addr && typeof addr === 'object');
    const baseUrl = `http://127.0.0.1:${addr.port}`;

    const admin = await login(baseUrl, 'admin', 'admin', 'AdminNewPassword1');
    const stateRes = await fetch(`${baseUrl}/api/state`, { headers: { cookie: admin.cookie } });
    assert.equal(stateRes.status, 200);
    const stateJson = (await stateRes.json()) as {
      data: {
        agentProfiles: Array<{ agentId: string; name: string; status: string }>;
        availableTeams: Array<{ teamId: string; teamName: string }>;
      };
    };
    const profiles = stateJson.data.agentProfiles.filter((profile) => profile.status === 'READY');
    assert.ok(profiles.length >= 6);
    const team = stateJson.data.availableTeams[0];
    assert.ok(team);
    const slots = [
      { slotId: 'STAGE_1_PM', slotName: '产品经理', agentId: profiles[0].agentId },
      { slotId: 'STAGE_2_PD', slotName: '体验设计', agentId: profiles[1].agentId },
      { slotId: 'STAGE_3A_TECH_SPEC', slotName: '技术方案', agentId: profiles[2].agentId },
      { slotId: 'STAGE_3B_ENGINEER', slotName: '工程实现', agentId: profiles[3].agentId },
      { slotId: 'STAGE_4_QA', slotName: '质量验收', agentId: profiles[4].agentId },
      { slotId: 'STAGE_5_DA', slotName: '数据复盘', agentId: profiles[5].agentId },
    ];

    const teamRes = await fetch(`${baseUrl}/api/agent-teams`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: admin.cookie },
      body: JSON.stringify({
        name: '项目级 Agent 团队',
        teamId: team.teamId,
        teamName: team.teamName,
        slots,
      }),
    });
    assert.equal(teamRes.status, 201);
    const teamJson = (await teamRes.json()) as { data: { agentTeam: { agentTeamId: string } } };
    const agentTeamId = teamJson.data.agentTeam.agentTeamId;

    const createProject = async (name: string): Promise<Record<string, unknown>> => {
      const res = await fetch(`${baseUrl}/api/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: admin.cookie },
        body: JSON.stringify({
          name,
          description: `${name} 的任务描述：实现一个可验收的功能。`,
          teamId: team.teamId,
          teamName: team.teamName,
          agentTeamId,
        }),
      });
      assert.equal(res.status, 201);
      const json = (await res.json()) as { data: { project: Record<string, unknown> } };
      return json.data.project;
    };

    const projectA = await createProject('项目 A');
    const projectB = await createProject('项目 B');
    const agentsA = projectA.agents as Array<Record<string, unknown>>;
    const agentsB = projectB.agents as Array<Record<string, unknown>>;
    assert.equal(agentsA.length, 6);
    assert.equal(agentsB.length, 6);
    assert.notEqual(agentsA[0].projectAgentId, agentsB[0].projectAgentId);
    assert.match(String(agentsA[0].projectAgentId), /^proj_/);

    const updateRes = await fetch(
      `${baseUrl}/api/projects/${String(projectA.projectId)}/agents/STAGE_1_PM`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', cookie: admin.cookie },
        body: JSON.stringify({ pluginIds: ['plugin_design_prototype'] }),
      },
    );
    assert.equal(updateRes.status, 200);
    const updatedJson = (await updateRes.json()) as {
      data: { project: { agents: Array<Record<string, unknown>> } };
    };
    const updatedA = updatedJson.data.project.agents.find((agent) => agent.slotId === 'STAGE_1_PM');
    assert.deepEqual(updatedA?.pluginIds, ['plugin_design_prototype']);
    assert.equal(updatedA?.configVersion, 2);

    const projectBRes = await fetch(`${baseUrl}/api/projects/${String(projectB.projectId)}`, {
      headers: { cookie: admin.cookie },
    });
    const projectBJson = (await projectBRes.json()) as {
      data: { project: { agents: Array<Record<string, unknown>> } };
    };
    const untouchedB = projectBJson.data.project.agents.find(
      (agent) => agent.slotId === 'STAGE_1_PM',
    );
    assert.deepEqual(untouchedB?.pluginIds, []);

    const startRes = await fetch(`${baseUrl}/api/projects/${String(projectA.projectId)}/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: admin.cookie },
      body: JSON.stringify({}),
    });
    assert.equal(startRes.status, 200);
    const startJson = (await startRes.json()) as {
      data: {
        project: { runIds: string[] };
        state: {
          project?: { projectId: string };
          agentProfiles?: Array<{ agentId: string }>;
          boundAgentProfiles?: Array<{ agentId: string; avatar?: { personName?: string } }>;
          sandboxWorkspaceSummary?: { generatedFiles: Array<{ relativePath: string }> };
          run?: {
            runId: string;
            blueprintSnapshot?: {
              nodes: Array<{ nodeId: string; boundAgentId: string | null }>;
            } | null;
            snapshots: Array<{
              snapshotId: string;
              stageId: string;
              state: string;
              agentRole?: string;
            }>;
          };
        };
      };
    };
    assert.equal(startJson.data.state.project?.projectId, projectA.projectId);
    assert.equal(startJson.data.project.runIds.length, 1);
    const blueprint = startJson.data.state.run?.blueprintSnapshot;
    assert.ok(blueprint, '项目启动应固化绑定了项目 Agent 的运行蓝图');
    for (const agent of agentsA) {
      const slotNode: { nodeId: string; boundAgentId: string | null } | undefined =
        blueprint.nodes.find((item) => item.nodeId === String(agent.slotId));
      assert.equal(slotNode?.boundAgentId, agent.projectAgentId);
    }
    assert.ok(
      (startJson.data.state.agentProfiles ?? []).every(
        (profile) => !String(profile.agentId).startsWith('proj_'),
      ),
      '可复用 Agent 目录不应包含项目副本',
    );
    assert.ok(
      (startJson.data.state.boundAgentProfiles ?? []).some((profile) =>
        String(profile.agentId).startsWith('proj_'),
      ),
      '项目副本应随状态返回，供界面显示真实姓名',
    );
    assert.ok(
      (startJson.data.state.sandboxWorkspaceSummary?.generatedFiles.length ?? 0) > 0,
      '工程岗位应把源码写入沙箱',
    );

    // 普通成员不能创建项目
    const member = await login(baseUrl, 'pm', 'pm', 'PmNewPassword1');
    const memberCreate = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: member.cookie },
      body: JSON.stringify({
        name: '成员越权项目',
        description: '不应该成功',
        teamId: team.teamId,
        agentTeamId,
      }),
    });
    assert.equal(memberCreate.status, 403);

    // 成员能看到自己 Team 的项目
    const memberProjects = await fetch(`${baseUrl}/api/projects`, {
      headers: { cookie: member.cookie },
    });
    assert.equal(memberProjects.status, 200);
    const memberJson = (await memberProjects.json()) as {
      data: { projects: Array<{ teamId: string }> };
    };
    assert.ok(memberJson.data.projects.every((project) => project.teamId === team.teamId));

    // 尚未认领的岗位不能释放，也不能留下释放审计
    const releaseIdle = await fetch(
      `${baseUrl}/api/projects/${String(projectA.projectId)}/agents/STAGE_5_DA/release`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: member.cookie },
        body: JSON.stringify({}),
      },
    );
    assert.equal(releaseIdle.status, 409);

    // 成员认领当前待门禁 Agent 后，可以 Approve / Reject
    const runInfo = startJson.data.state.run;
    assert.ok(runInfo);
    const pending = runInfo.snapshots.find((snapshot) => snapshot.state === 'PENDING_HUMAN_GATE');
    assert.ok(pending, '项目首次运行应停在待人工确认门禁');
    const pendingAgent = agentsA.find((agent) => agent.slotId === pending.stageId);
    assert.equal(pending.agentRole, pendingAgent?.projectAgentId);
    const claimRes = await fetch(
      `${baseUrl}/api/projects/${String(projectA.projectId)}/agents/${pending.stageId}/claim`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', cookie: member.cookie },
        body: JSON.stringify({}),
      },
    );
    assert.equal(claimRes.status, 200);
    const claimedStateRes = await fetch(`${baseUrl}/api/state?runId=${runInfo.runId}`, {
      headers: { cookie: member.cookie },
    });
    const claimedState = (await claimedStateRes.json()) as {
      data: {
        notifications?: Array<{
          stageId: string;
          requiresHumanAction: boolean;
          resolved: boolean;
          accessEvaluation?: { canApproveOrArbitrate: boolean };
        }>;
        auditTimeline?: Array<{ actionType: string }>;
      };
    };
    const claimedNotif = claimedState.data.notifications?.find(
      (item) =>
        item.stageId === pending.stageId && item.requiresHumanAction && item.resolved !== true,
    );
    assert.equal(claimedNotif?.accessEvaluation?.canApproveOrArbitrate, true);
    assert.equal(
      claimedState.data.auditTimeline?.some((entry) => entry.actionType === 'USER_RELEASE_AGENT'),
      false,
    );
    const decisionRes = await fetch(`${baseUrl}/api/decisions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: member.cookie },
      body: JSON.stringify({
        runId: runInfo.runId,
        snapshotId: pending.snapshotId,
        verdict: 'APPROVE',
        comment: '认领人确认通过',
      }),
    });
    assert.equal(decisionRes.status, 200);
    const decisionJson = (await decisionRes.json()) as {
      data: { humanDecisions: Array<{ reviewerActor: string }> };
    };
    assert.ok(
      decisionJson.data.humanDecisions.some((decision) =>
        decision.reviewerActor.includes('Agent 认领人'),
      ),
    );

    // 认领人可以修改该项目 Agent 的项目级配置，未认领的岗位仍不可改
    const patchMine = await fetch(
      `${baseUrl}/api/projects/${String(projectA.projectId)}/agents/${pending.stageId}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', cookie: member.cookie },
        body: JSON.stringify({ pluginIds: ['plugin_design_prototype'] }),
      },
    );
    assert.equal(patchMine.status, 200);
    const otherSlot = slots.find((slot) => slot.slotId !== pending.stageId)?.slotId;
    assert.ok(otherSlot);
    const patchOther = await fetch(
      `${baseUrl}/api/projects/${String(projectA.projectId)}/agents/${otherSlot}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', cookie: member.cookie },
        body: JSON.stringify({ pluginIds: [] }),
      },
    );
    assert.equal(patchOther.status, 403);

    // 非认领人不能在该项目阶段发表门禁留言；认领人可以
    const other = await login(baseUrl, 'da', 'da', 'DaNewPassword1');
    const otherComment = await fetch(`${baseUrl}/api/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: other.cookie },
      body: JSON.stringify({
        runId: runInfo.runId,
        stageId: pending.stageId,
        content: '非认领人尝试留言',
      }),
    });
    assert.equal(otherComment.status, 403);
    const ownerComment = await fetch(`${baseUrl}/api/comments`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: member.cookie },
      body: JSON.stringify({
        runId: runInfo.runId,
        stageId: pending.stageId,
        content: '认领人补充说明',
      }),
    });
    assert.equal(ownerComment.status, 200);

    const auditRes = await fetch(`${baseUrl}/api/state`, { headers: { cookie: member.cookie } });
    const auditJson = (await auditRes.json()) as {
      data: {
        auditTimeline: Array<{
          actionType: string;
          actorType?: string;
          actorUserId?: string;
          agentId?: string;
        }>;
      };
    };
    assert.ok(
      auditJson.data.auditTimeline.some(
        (entry) =>
          entry.actorType === 'USER' &&
          entry.actorUserId === member.userId &&
          entry.actionType === 'USER_CLAIM_AGENT',
      ),
      '操作历史应记录用户认领行为',
    );
    assert.ok(
      auditJson.data.auditTimeline.some(
        (entry) => entry.actorType === 'USER' && entry.actionType === 'USER_GATE_COMMENT',
      ),
      '操作历史应记录用户门禁留言',
    );
    assert.ok(
      auditJson.data.auditTimeline.some(
        (entry) =>
          entry.actorType === 'AGENT' &&
          typeof entry.agentId === 'string' &&
          entry.agentId.startsWith('proj_'),
      ),
      '操作历史中的 Agent 事件应指向项目内 Agent',
    );
  });
});
