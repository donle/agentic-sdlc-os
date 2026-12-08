/**
 * @file WorkbenchApiClient.ts
 * @description 企业级多角色前端 REST API 与 SSE (Server-Sent Events) 客户端：
 * 优先使用 F1 HttpOnly 会话 Cookie（`credentials: 'same-origin'`），演示未登录模式向下兼容 `X-Actor-Id`。
 */

import type {
  AgentEvalReportDto,
  AgentPluginManifestDto,
  AgentProfileDto,
  AgentTeamDto,
  AuthMeDto,
  AuthUserDto,
  DashboardStateDto,
  EventHistoryPageDto,
  KnowledgeBaseDto,
  LoginAuditEntryDto,
  MarketplaceAgentListingDto,
  MarketplaceSquadListingDto,
  ModelBaselineCheckDto,
  NotificationDto,
  PlaygroundRunResultDto,
  PmChatMessageDto,
  ProjectDto,
  RagQueryMatchDto,
  RecommendedSquadPresetDto,
  RuntimeLlmGatewayStatusDto,
  SandboxBranchDiffDto,
  SandboxVerificationSummaryDto,
  SkillDefinitionDto,
  TeamConfigDto,
  WorkflowBlueprintDto,
  WorkflowDomainEventDto,
  WorkflowTemplateItemDto,
} from './types.ts';

interface ApiResponseEnvelope<T> {
  readonly ok: boolean;
  readonly data?: T;
  readonly error?: string;
  readonly mustChangePassword?: boolean;
  readonly retryAfterSec?: number;
}

export class ApiHttpError extends Error {
  public readonly statusCode: number;
  public readonly mustChangePassword: boolean;
  public readonly retryAfterSec?: number;

  public constructor(
    statusCode: number,
    message: string,
    extra?: { mustChangePassword?: boolean; retryAfterSec?: number },
  ) {
    super(message);
    this.name = 'ApiHttpError';
    this.statusCode = statusCode;
    this.mustChangePassword = Boolean(extra?.mustChangePassword);
    this.retryAfterSec = extra?.retryAfterSec;
  }
}

export class WorkbenchApiClient {
  private activeActorUserId = 'user-admin-01';
  private activeRunId: string | null = null;
  private activeEventSource: EventSource | null = null;
  private sessionAuthenticated = false;
  private readonly baseUrl: string;
  private readonly cookieJarEnabled: boolean;
  private readonly cookieStore = new Map<string, string>();
  private onUnauthorizedCallback: (() => void) | null = null;
  private onMustChangePasswordCallback: (() => void) | null = null;

  public constructor(options?: { baseUrl?: string; cookieJar?: boolean }) {
    this.baseUrl = options?.baseUrl?.replace(/\/$/, '') ?? '';
    this.cookieJarEnabled = Boolean(options?.cookieJar);
  }

  public setAuthCallbacks(callbacks: {
    onUnauthorized?: (() => void) | null;
    onMustChangePassword?: (() => void) | null;
  }): void {
    if (callbacks.onUnauthorized !== undefined) {
      this.onUnauthorizedCallback = callbacks.onUnauthorized;
    }
    if (callbacks.onMustChangePassword !== undefined) {
      this.onMustChangePasswordCallback = callbacks.onMustChangePassword;
    }
  }

  public isSessionAuthenticated(): boolean {
    return this.sessionAuthenticated;
  }

  public setSessionAuthenticated(authenticated: boolean): void {
    this.sessionAuthenticated = authenticated;
  }

  public getActiveActorUserId(): string {
    return this.activeActorUserId;
  }

  public setActiveActorUserId(userId: string): void {
    this.activeActorUserId = userId;
  }

  public getActiveRunId(): string | null {
    return this.activeRunId;
  }

  public setActiveRunId(runId: string | null): void {
    this.activeRunId = runId;
  }

  private trackActiveRun(state: DashboardStateDto): DashboardStateDto {
    if (state.run?.runId) {
      this.activeRunId = state.run.runId;
    }
    return state;
  }

  private resolveRunIdPayload(runId?: string): { runId?: string } {
    const target = runId ?? this.activeRunId ?? undefined;
    return target ? { runId: target } : {};
  }

  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (!this.sessionAuthenticated) {
      headers['X-Actor-Id'] = this.activeActorUserId;
    }
    if (this.cookieJarEnabled && this.cookieStore.size > 0) {
      headers['Cookie'] = [...this.cookieStore.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
    }
    return headers;
  }

  private captureResponseCookies(res: Response): void {
    if (!this.cookieJarEnabled) {
      return;
    }
    const headersWithSetCookie = res.headers as Headers & { getSetCookie?: () => string[] };
    const setCookies =
      typeof headersWithSetCookie.getSetCookie === 'function'
        ? headersWithSetCookie.getSetCookie()
        : res.headers.get('set-cookie')
          ? [res.headers.get('set-cookie') as string]
          : [];
    for (const raw of setCookies) {
      const firstPart = raw.split(';')[0]?.trim();
      if (!firstPart) {
        continue;
      }
      const eqIdx = firstPart.indexOf('=');
      if (eqIdx <= 0) {
        continue;
      }
      const name = firstPart.slice(0, eqIdx).trim();
      const val = firstPart.slice(eqIdx + 1).trim();
      if (/Max-Age=0\b/i.test(raw) || val === '') {
        this.cookieStore.delete(name);
      } else {
        this.cookieStore.set(name, val);
      }
    }
  }

  private async requestJson<T>(
    urlPath: string,
    init?: RequestInit & { suppressAuthCallbacks?: boolean },
  ): Promise<T> {
    const { suppressAuthCallbacks, headers: extraHeaders, ...restInit } = init ?? {};
    const mergedHeaders: Record<string, string> = {
      ...this.buildHeaders(),
      ...(extraHeaders as Record<string, string> | undefined),
    };
    const res = await fetch(`${this.baseUrl}${urlPath}`, {
      credentials: 'same-origin',
      ...restInit,
      headers: mergedHeaders,
    });
    this.captureResponseCookies(res);
    const json = (await res.json().catch(() => ({ ok: false }))) as ApiResponseEnvelope<T>;
    if (!res.ok || !json.ok) {
      const retryHeader = res.headers.get('retry-after');
      const retryAfterSec =
        json.retryAfterSec ??
        (retryHeader && Number.isFinite(Number(retryHeader)) ? Number(retryHeader) : undefined);
      if (res.status === 401 && !suppressAuthCallbacks) {
        this.sessionAuthenticated = false;
        this.onUnauthorizedCallback?.();
      }
      if (res.status === 403 && json.mustChangePassword && !suppressAuthCallbacks) {
        this.onMustChangePasswordCallback?.();
      }
      throw new ApiHttpError(res.status, json.error ?? `请求失败 (${res.status})`, {
        mustChangePassword: json.mustChangePassword,
        retryAfterSec,
      });
    }
    return json.data as T;
  }

  // ---- F1 / F2 认证与用户管理 API ----

  public async fetchAuthMe(): Promise<AuthMeDto> {
    const data = await this.requestJson<AuthMeDto>('/api/auth/me', {
      suppressAuthCallbacks: true,
    });
    this.sessionAuthenticated = true;
    this.activeActorUserId = data.user.userId;
    return data;
  }

  public async login(username: string, password: string): Promise<AuthUserDto> {
    const data = await this.requestJson<{ user: AuthUserDto }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
      suppressAuthCallbacks: true,
    });
    this.sessionAuthenticated = true;
    this.activeActorUserId = data.user.userId;
    return data.user;
  }

  public async logout(): Promise<void> {
    try {
      await this.requestJson<Record<string, unknown>>('/api/auth/logout', {
        method: 'POST',
        body: JSON.stringify({}),
        suppressAuthCallbacks: true,
      });
    } finally {
      this.sessionAuthenticated = false;
      this.cookieStore.clear();
    }
  }

  public async changePassword(oldPassword: string, newPassword: string): Promise<void> {
    await this.requestJson<Record<string, unknown>>('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ oldPassword, newPassword }),
    });
  }

  public async actAs(targetUserId: string): Promise<AuthMeDto> {
    const data = await this.requestJson<AuthMeDto>('/api/auth/act-as', {
      method: 'POST',
      body: JSON.stringify({ targetUserId }),
    });
    this.sessionAuthenticated = true;
    this.activeActorUserId = data.user.userId;
    return data;
  }

  public async exitActAs(): Promise<AuthMeDto> {
    const data = await this.requestJson<AuthMeDto>('/api/auth/exit-act-as', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    this.sessionAuthenticated = true;
    this.activeActorUserId = data.user.userId;
    return data;
  }

  public async listAdminUsers(): Promise<ReadonlyArray<AuthUserDto>> {
    const data = await this.requestJson<{ users: ReadonlyArray<AuthUserDto> }>('/api/admin/users');
    return data.users;
  }

  public async createAdminUser(input: {
    username: string;
    displayName: string;
    jobTitle?: string;
    department?: string;
    teamId?: string;
    teamName?: string;
    tier: 'ADMIN' | 'MEMBER';
    avatarBadge?: string;
    tempPassword?: string;
  }): Promise<{ user: AuthUserDto; tempPassword?: string }> {
    return await this.requestJson<{ user: AuthUserDto; tempPassword?: string }>(
      '/api/admin/users',
      {
        method: 'POST',
        body: JSON.stringify(input),
      },
    );
  }

  public async updateAdminUser(
    userId: string,
    patch: {
      displayName?: string;
      jobTitle?: string;
      department?: string;
      teamId?: string;
      teamName?: string;
      tier?: 'ADMIN' | 'MEMBER';
      status?: 'ACTIVE' | 'DISABLED';
    },
  ): Promise<AuthUserDto> {
    const data = await this.requestJson<{ user: AuthUserDto }>(
      `/api/admin/users/${encodeURIComponent(userId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify(patch),
      },
    );
    return data.user;
  }

  public async listProjects(): Promise<{
    projects: ReadonlyArray<ProjectDto>;
    agentTeams: ReadonlyArray<AgentTeamDto>;
  }> {
    return await this.requestJson<{
      projects: ReadonlyArray<ProjectDto>;
      agentTeams: ReadonlyArray<AgentTeamDto>;
    }>('/api/projects');
  }

  public async listAgentTeams(): Promise<ReadonlyArray<AgentTeamDto>> {
    const data = await this.requestJson<{ teams: ReadonlyArray<AgentTeamDto> }>('/api/agent-teams');
    return data.teams;
  }

  public async createAgentTeam(input: {
    name: string;
    description?: string;
    teamId: string;
    teamName?: string;
    slots: ReadonlyArray<{ slotId: string; slotName: string; agentId: string }>;
  }): Promise<AgentTeamDto> {
    const data = await this.requestJson<{ agentTeam: AgentTeamDto }>('/api/agent-teams', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return data.agentTeam;
  }

  public async createProject(input: {
    name: string;
    description: string;
    teamId: string;
    teamName?: string;
    agentTeamId: string;
  }): Promise<ProjectDto> {
    const data = await this.requestJson<{ project: ProjectDto }>('/api/projects', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return data.project;
  }

  public async startProject(
    projectId: string,
  ): Promise<{ project: ProjectDto; state: DashboardStateDto }> {
    return await this.requestJson<{ project: ProjectDto; state: DashboardStateDto }>(
      `/api/projects/${encodeURIComponent(projectId)}/start`,
      { method: 'POST', body: JSON.stringify({}) },
    );
  }

  public async claimProjectAgent(projectId: string, slotId: string): Promise<ProjectDto> {
    const data = await this.requestJson<{ project: ProjectDto }>(
      `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(slotId)}/claim`,
      { method: 'POST', body: JSON.stringify({}) },
    );
    return data.project;
  }

  public async releaseProjectAgent(projectId: string, slotId: string): Promise<ProjectDto> {
    const data = await this.requestJson<{ project: ProjectDto }>(
      `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(slotId)}/release`,
      { method: 'POST', body: JSON.stringify({}) },
    );
    return data.project;
  }

  public async updateProjectAgent(
    projectId: string,
    slotId: string,
    patch: {
      knowledgeBaseIds?: ReadonlyArray<string>;
      pluginIds?: ReadonlyArray<string>;
      skillIds?: ReadonlyArray<string>;
    },
  ): Promise<ProjectDto> {
    const data = await this.requestJson<{ project: ProjectDto }>(
      `/api/projects/${encodeURIComponent(projectId)}/agents/${encodeURIComponent(slotId)}`,
      { method: 'PATCH', body: JSON.stringify(patch) },
    );
    return data.project;
  }

  public async resetAdminUserPassword(userId: string): Promise<{ tempPassword: string }> {
    return await this.requestJson<{ tempPassword: string }>(
      `/api/admin/users/${encodeURIComponent(userId)}/reset-password`,
      {
        method: 'POST',
        body: JSON.stringify({}),
      },
    );
  }

  public async fetchLoginAudit(params?: {
    username?: string;
    limit?: number;
  }): Promise<ReadonlyArray<LoginAuditEntryDto>> {
    const query = new URLSearchParams();
    if (params?.username) {
      query.set('username', params.username);
    }
    if (params?.limit) {
      query.set('limit', String(params.limit));
    }
    const suffix = query.toString() ? `?${query.toString()}` : '';
    const data = await this.requestJson<{ entries: ReadonlyArray<LoginAuditEntryDto> }>(
      `/api/admin/login-audit${suffix}`,
    );
    return data.entries;
  }

  // ---- 核心工作流业务 API ----

  public async fetchDashboardState(runId?: string): Promise<DashboardStateDto> {
    const targetRunId = runId ?? this.activeRunId ?? undefined;
    const query = new URLSearchParams();
    if (!this.sessionAuthenticated) {
      query.set('actorId', this.activeActorUserId);
    }
    if (targetRunId) {
      query.set('runId', targetRunId);
    }
    const qs = query.toString();
    const data = await this.requestJson<DashboardStateDto>(`/api/state${qs ? `?${qs}` : ''}`);
    return this.trackActiveRun(data);
  }

  public async selectRun(runId: string): Promise<DashboardStateDto> {
    const payload: Record<string, unknown> = { runId };
    if (!this.sessionAuthenticated) {
      payload.actorUserId = this.activeActorUserId;
    }
    const data = await this.requestJson<DashboardStateDto>('/api/runs/select', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return this.trackActiveRun(data);
  }

  public async launchPresetProposal(
    preset: string,
    team?: { teamId?: string; teamName?: string },
  ): Promise<DashboardStateDto> {
    const payload: Record<string, unknown> = {
      preset,
      ...(team?.teamId ? { teamId: team.teamId } : {}),
      ...(team?.teamName ? { teamName: team.teamName } : {}),
    };
    if (!this.sessionAuthenticated) {
      payload.actorUserId = this.activeActorUserId;
    }
    const data = await this.requestJson<DashboardStateDto>('/api/proposals', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return this.trackActiveRun(data);
  }

  public async createCustomProposal(params: {
    title: string;
    summary: string;
    requirements: Record<string, string>;
    involvesDatabaseMigration: boolean;
    involvesPermissionOrPayment: boolean;
    simulateNegotiationConflict: boolean;
    teamId?: string;
    teamName?: string;
  }): Promise<DashboardStateDto> {
    const payload: Record<string, unknown> = {
      preset: 'CUSTOM',
      ...params,
    };
    if (!this.sessionAuthenticated) {
      payload.actorUserId = this.activeActorUserId;
    }
    const data = await this.requestJson<DashboardStateDto>('/api/proposals', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return this.trackActiveRun(data);
  }

  public async listWorkflowTemplates(): Promise<{
    readonly activeTemplateFile: string;
    readonly templates: ReadonlyArray<WorkflowTemplateItemDto>;
  }> {
    return await this.requestJson<{
      activeTemplateFile: string;
      templates: ReadonlyArray<WorkflowTemplateItemDto>;
    }>('/api/workflows/templates');
  }

  /** G3：按阶段与时间范围分页拉取交互历史事件 */
  public async fetchEventHistory(params?: {
    runId?: string;
    stageId?: string;
    since?: string;
    until?: string;
    offset?: number;
    limit?: number;
  }): Promise<EventHistoryPageDto> {
    const query = new URLSearchParams();
    const targetRunId = params?.runId ?? this.activeRunId ?? undefined;
    if (targetRunId) {
      query.set('runId', targetRunId);
    }
    if (params?.stageId) {
      query.set('stageId', params.stageId);
    }
    if (params?.since) {
      query.set('since', params.since);
    }
    if (params?.until) {
      query.set('until', params.until);
    }
    if (params?.offset !== undefined) {
      query.set('offset', String(params.offset));
    }
    if (params?.limit !== undefined) {
      query.set('limit', String(params.limit));
    }
    const qs = query.toString();
    return await this.requestJson<EventHistoryPageDto>(`/api/events/history${qs ? `?${qs}` : ''}`, {
      method: 'GET',
    });
  }

  public async switchWorkflowTemplate(templateFileName: string): Promise<DashboardStateDto> {
    const payload: Record<string, unknown> = { templateFileName };
    if (!this.sessionAuthenticated) {
      payload.actorUserId = this.activeActorUserId;
    }
    const data = await this.requestJson<DashboardStateDto>('/api/workflows/template', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return this.trackActiveRun(data);
  }

  public async submitGateDecision(
    snapshotId: string,
    verdict: string,
    comment: string,
    runId?: string,
    extraTokenBudget?: number,
  ): Promise<DashboardStateDto> {
    const payload: Record<string, unknown> = {
      ...this.resolveRunIdPayload(runId),
      snapshotId,
      verdict,
      comment,
    };
    if (extraTokenBudget !== undefined) {
      payload.extraTokenBudget = extraTokenBudget;
    }
    if (!this.sessionAuthenticated) {
      payload.actorUserId = this.activeActorUserId;
    }
    const data = await this.requestJson<DashboardStateDto>('/api/decisions', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return this.trackActiveRun(data);
  }

  public async retryAbortedRun(params: {
    runId?: string;
    snapshotId?: string;
    comment?: string;
    extraTokenBudget?: number;
  }): Promise<DashboardStateDto> {
    const payload: Record<string, unknown> = {
      ...this.resolveRunIdPayload(params.runId),
    };
    if (params.snapshotId) {
      payload.snapshotId = params.snapshotId;
    }
    if (params.comment) {
      payload.comment = params.comment;
    }
    if (params.extraTokenBudget !== undefined) {
      payload.extraTokenBudget = params.extraTokenBudget;
    }
    if (!this.sessionAuthenticated) {
      payload.actorUserId = this.activeActorUserId;
    }
    const data = await this.requestJson<DashboardStateDto>('/api/runs/retry', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return this.trackActiveRun(data);
  }

  public async postTeamComment(
    stageId: string,
    content: string,
    runId?: string,
  ): Promise<DashboardStateDto> {
    const payload: Record<string, unknown> = {
      ...this.resolveRunIdPayload(runId),
      stageId,
      content,
    };
    if (!this.sessionAuthenticated) {
      payload.actorUserId = this.activeActorUserId;
    }
    const data = await this.requestJson<DashboardStateDto>('/api/comments', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return this.trackActiveRun(data);
  }

  public async chatWithPm(
    message: string,
    runId?: string,
  ): Promise<{
    readonly userMessage: PmChatMessageDto;
    readonly pmReply: PmChatMessageDto;
    readonly actionTaken: 'NONE' | 'GATE_DECISION' | 'DISPATCH_ROLLBACK';
    readonly dashboardState: DashboardStateDto;
  }> {
    const payload: Record<string, unknown> = {
      ...this.resolveRunIdPayload(runId),
      message,
    };
    if (!this.sessionAuthenticated) {
      payload.actorUserId = this.activeActorUserId;
    }
    const data = await this.requestJson<{
      userMessage: PmChatMessageDto;
      pmReply: PmChatMessageDto;
      actionTaken: 'NONE' | 'GATE_DECISION' | 'DISPATCH_ROLLBACK';
      dashboardState: DashboardStateDto;
    }>('/api/pm/chat', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return {
      ...data,
      dashboardState: this.trackActiveRun(data.dashboardState),
    };
  }

  public async sendSupervisorRollback(
    targetStageId: string,
    dialogueInstruction: string,
    runId?: string,
  ): Promise<DashboardStateDto> {
    const payload: Record<string, unknown> = {
      ...this.resolveRunIdPayload(runId),
      targetStageId: targetStageId || undefined,
      dialogueInstruction,
    };
    if (!this.sessionAuthenticated) {
      payload.actorUserId = this.activeActorUserId;
    }
    const data = await this.requestJson<DashboardStateDto>('/api/supervisor/rollback', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return this.trackActiveRun(data);
  }

  public async fetchSandboxFileContent(
    relativePath: string,
    runId?: string,
    branchId?: string,
  ): Promise<{
    readonly relativePath: string;
    readonly branchId: string;
    readonly content: string;
  }> {
    const targetRunId = runId ?? this.activeRunId ?? undefined;
    const query = new URLSearchParams({ path: relativePath });
    if (!this.sessionAuthenticated) {
      query.set('actorId', this.activeActorUserId);
    }
    if (targetRunId) {
      query.set('runId', targetRunId);
    }
    if (branchId) {
      query.set('branchId', branchId);
    }
    return await this.requestJson<{
      relativePath: string;
      branchId: string;
      content: string;
    }>(`/api/sandbox/file?${query.toString()}`);
  }

  public async listSandboxFiles(
    runId?: string,
    branchId?: string,
  ): Promise<{
    readonly runId: string;
    readonly branchId: string;
    readonly files: ReadonlyArray<{ relativePath: string; sizeBytes: number }>;
  }> {
    const targetRunId = runId ?? this.activeRunId ?? undefined;
    const query = new URLSearchParams();
    if (!this.sessionAuthenticated) {
      query.set('actorId', this.activeActorUserId);
    }
    if (targetRunId) {
      query.set('runId', targetRunId);
    }
    if (branchId) {
      query.set('branchId', branchId);
    }
    const suffix = query.toString();
    return await this.requestJson(`/api/sandbox/files${suffix ? `?${suffix}` : ''}`);
  }

  public async saveSandboxFileContent(input: {
    relativePath: string;
    content: string;
    runId?: string;
    branchId?: string;
    runTests?: boolean;
  }): Promise<{
    readonly saved: {
      readonly relativePath: string;
      readonly sizeBytes: number;
      readonly lineCount: number;
    };
    readonly verification: SandboxVerificationSummaryDto | null;
    readonly dashboardState: DashboardStateDto;
  }> {
    const payload: Record<string, unknown> = {
      path: input.relativePath,
      content: input.content,
      runTests: Boolean(input.runTests),
      ...(input.branchId ? { branchId: input.branchId } : {}),
      ...this.resolveRunIdPayload(input.runId),
    };
    if (!this.sessionAuthenticated) {
      payload.actorUserId = this.activeActorUserId;
    }
    const res = await this.requestJson<{
      readonly saved: {
        readonly relativePath: string;
        readonly sizeBytes: number;
        readonly lineCount: number;
      };
      readonly verification: SandboxVerificationSummaryDto | null;
      readonly dashboardState: DashboardStateDto;
    }>('/api/sandbox/file', {
      method: 'PUT',
      body: JSON.stringify(payload),
    });
    this.trackActiveRun(res.dashboardState);
    return res;
  }

  public async fetchSandboxBranchDiff(params?: {
    runId?: string;
    branchId?: string;
    baseBranchId?: string;
  }): Promise<{
    readonly diff: SandboxBranchDiffDto;
    readonly branches: ReadonlyArray<string>;
  }> {
    const targetRunId = params?.runId ?? this.activeRunId ?? undefined;
    const query = new URLSearchParams();
    if (!this.sessionAuthenticated) {
      query.set('actorId', this.activeActorUserId);
    }
    if (targetRunId) {
      query.set('runId', targetRunId);
    }
    if (params?.branchId) {
      query.set('branchId', params.branchId);
    }
    if (params?.baseBranchId) {
      query.set('baseBranchId', params.baseBranchId);
    }
    const suffix = query.toString();
    return await this.requestJson(`/api/sandbox/diff${suffix ? `?${suffix}` : ''}`);
  }

  public getSandboxZipExportUrl(runId?: string): string {
    const targetRunId = runId ?? this.activeRunId ?? undefined;
    const query = new URLSearchParams();
    if (!this.sessionAuthenticated) {
      query.set('actorId', this.activeActorUserId);
    }
    if (targetRunId) {
      query.set('runId', targetRunId);
    }
    const suffix = query.toString();
    return `${this.baseUrl}/api/sandbox/export${suffix ? `?${suffix}` : ''}`;
  }

  public async downloadSandboxWorkspaceZip(runId?: string): Promise<{
    readonly blob: Blob;
    readonly filename: string;
    readonly bytes: Uint8Array;
  }> {
    const url = this.getSandboxZipExportUrl(runId);
    const headers = this.buildHeaders();
    delete headers['Content-Type'];
    const res = await fetch(url, {
      method: 'GET',
      credentials: 'same-origin',
      headers,
    });
    if (!res.ok) {
      throw new ApiHttpError(res.status, `打包导出 ZIP 失败 (HTTP ${res.status})`);
    }
    const disposition = res.headers.get('content-disposition') ?? '';
    const fileMatch = /filename="([^"]+)"/.exec(disposition);
    const filename = fileMatch?.[1] ?? 'workspace-deliverables.zip';
    const arrBuf = await res.arrayBuffer();
    const bytes = new Uint8Array(arrBuf);
    return {
      blob: new Blob([arrBuf], { type: 'application/zip' }),
      filename,
      bytes,
    };
  }

  public async triggerLiveSandboxVerification(runId?: string): Promise<{
    readonly verification: SandboxVerificationSummaryDto;
    readonly executionLog: string;
    readonly dashboardState: DashboardStateDto;
  }> {
    const payload: Record<string, unknown> = {
      ...this.resolveRunIdPayload(runId),
    };
    if (!this.sessionAuthenticated) {
      payload.actorUserId = this.activeActorUserId;
    }
    const data = await this.requestJson<{
      verification: SandboxVerificationSummaryDto;
      dashboardState: DashboardStateDto;
    }>('/api/sandbox/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return {
      verification: data.verification,
      executionLog: data.verification.executionLog,
      dashboardState: this.trackActiveRun(data.dashboardState),
    };
  }

  public async queryNegativeExperienceRag(
    stageId: string,
    queryText: string,
  ): Promise<ReadonlyArray<RagQueryMatchDto>> {
    const data = await this.requestJson<{ matches: ReadonlyArray<RagQueryMatchDto> }>(
      '/api/rag/query',
      {
        method: 'POST',
        body: JSON.stringify({ stageId, queryText }),
      },
    );
    return data.matches;
  }

  /** A4：执行模型能力基线体检（admin-only；两级端点各 3 个固定 JSON 任务） */
  public async runModelBaseline(): Promise<ModelBaselineCheckDto> {
    return await this.requestJson<ModelBaselineCheckDto>('/api/admin/model-baseline', {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  public async ingestNegativeExperienceLesson(
    stageId: string,
    lessonText: string,
    runId?: string,
  ): Promise<DashboardStateDto> {
    const payload: Record<string, unknown> = {
      ...this.resolveRunIdPayload(runId),
      stageId,
      lessonText,
    };
    if (!this.sessionAuthenticated) {
      payload.actorUserId = this.activeActorUserId;
    }
    const data = await this.requestJson<DashboardStateDto>('/api/rag/ingest', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return this.trackActiveRun(data);
  }

  public async updateAdminGovernanceConfig(params: {
    maxNegotiationTurns: number;
    highRiskScoreThreshold: number;
    allowSpecialistCrossStageRollback: boolean;
    runId?: string;
  }): Promise<DashboardStateDto> {
    const { runId, ...rest } = params;
    const payload: Record<string, unknown> = {
      ...this.resolveRunIdPayload(runId),
      ...rest,
    };
    if (!this.sessionAuthenticated) {
      payload.actorUserId = this.activeActorUserId;
    }
    const data = await this.requestJson<DashboardStateDto>('/api/admin/governance', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    return this.trackActiveRun(data);
  }

  public closeRealtimeEventStream(): void {
    if (this.activeEventSource) {
      this.activeEventSource.close();
      this.activeEventSource = null;
    }
  }

  public subscribeRealtimeEventStream(
    onStateUpdate: (state: DashboardStateDto) => void,
    onConnectionChange?: (connected: boolean) => void,
    runId?: string,
    handlers?: {
      onRunEvent?: (event: WorkflowDomainEventDto) => void;
      onUserNotification?: (notif: NotificationDto) => void;
    },
  ): () => void {
    if (typeof EventSource === 'undefined') {
      return () => undefined;
    }
    this.closeRealtimeEventStream();
    const query = new URLSearchParams();
    if (!this.sessionAuthenticated) {
      query.set('actorId', this.activeActorUserId);
    }
    const targetRunId = runId ?? this.activeRunId ?? undefined;
    if (targetRunId) {
      query.set('runId', targetRunId);
    }
    const qs = query.toString();
    const source = new EventSource(`${this.baseUrl}/api/events/stream${qs ? `?${qs}` : ''}`);
    this.activeEventSource = source;

    source.addEventListener('open', () => {
      onConnectionChange?.(true);
    });
    source.addEventListener('state_updated', (event: Event) => {
      try {
        const raw = (event as { data?: unknown }).data;
        if (typeof raw !== 'string') {
          return;
        }
        const parsed = JSON.parse(raw) as DashboardStateDto;
        this.trackActiveRun(parsed);
        onStateUpdate(parsed);
      } catch {
        // Ignore malformed SSE payload
      }
    });
    source.addEventListener('run_event', (event: Event) => {
      try {
        const raw = (event as { data?: unknown }).data;
        if (typeof raw !== 'string') {
          return;
        }
        const parsed = JSON.parse(raw) as WorkflowDomainEventDto;
        handlers?.onRunEvent?.(parsed);
      } catch {
        // Ignore malformed incremental event payload
      }
    });
    source.addEventListener('user_notification', (event: Event) => {
      try {
        const raw = (event as { data?: unknown }).data;
        if (typeof raw !== 'string') {
          return;
        }
        const parsed = JSON.parse(raw) as NotificationDto;
        handlers?.onUserNotification?.(parsed);
      } catch {
        // Ignore malformed incremental notification payload
      }
    });
    source.addEventListener('error', () => {
      onConnectionChange?.(false);
    });

    return () => {
      source.close();
      if (this.activeEventSource === source) {
        this.activeEventSource = null;
      }
    };
  }

  // ---- Phase 5/6：独立 Agent 资产、角色扩展插件、知识库、渐进式 Skill、工作流蓝图与装配 API ----

  public async listPlugins(): Promise<ReadonlyArray<AgentPluginManifestDto>> {
    const res = await this.requestJson<{ plugins: ReadonlyArray<AgentPluginManifestDto> }>(
      '/api/plugins',
    );
    return res.plugins;
  }

  public async listRecommendedSquads(): Promise<ReadonlyArray<RecommendedSquadPresetDto>> {
    const res = await this.requestJson<{ squads: ReadonlyArray<RecommendedSquadPresetDto> }>(
      '/api/squads/recommended',
    );
    return res.squads;
  }

  public async listMarketplaceAgents(): Promise<ReadonlyArray<MarketplaceAgentListingDto>> {
    const res = await this.requestJson<{ agents: ReadonlyArray<MarketplaceAgentListingDto> }>(
      '/api/marketplace/agents',
    );
    return res.agents;
  }

  public async listMarketplaceSquads(): Promise<ReadonlyArray<MarketplaceSquadListingDto>> {
    const res = await this.requestJson<{ squads: ReadonlyArray<MarketplaceSquadListingDto> }>(
      '/api/marketplace/squads',
    );
    return res.squads;
  }

  public async installMarketplaceAgent(listingId: string): Promise<AgentProfileDto> {
    const res = await this.requestJson<{ agent: AgentProfileDto }>(
      `/api/marketplace/agents/${encodeURIComponent(listingId)}/install`,
      { method: 'POST', body: JSON.stringify({}) },
    );
    return res.agent;
  }

  public async composeMarketplaceTeam(input: {
    name: string;
    slots: ReadonlyArray<{ slotId: string; listingId: string }>;
  }): Promise<{
    readonly team: TeamConfigDto;
    readonly blueprint: WorkflowBlueprintDto;
    readonly agents: ReadonlyArray<AgentProfileDto>;
  }> {
    return await this.requestJson('/api/marketplace/compose', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  public async installMarketplaceSquad(listingId: string): Promise<{
    readonly team: TeamConfigDto;
    readonly blueprint: WorkflowBlueprintDto;
    readonly agents: ReadonlyArray<AgentProfileDto>;
  }> {
    return await this.requestJson(
      `/api/marketplace/squads/${encodeURIComponent(listingId)}/install`,
      { method: 'POST', body: JSON.stringify({}) },
    );
  }

  public async listTeams(): Promise<ReadonlyArray<TeamConfigDto>> {
    const res = await this.requestJson<{ teams: ReadonlyArray<TeamConfigDto> }>('/api/teams');
    return res.teams;
  }

  public async updateTeam(
    teamId: string,
    patch: {
      name?: string;
      slots?: ReadonlyArray<{ slotId: string; agentId: string }>;
    },
  ): Promise<{ readonly team: TeamConfigDto; readonly blueprint?: WorkflowBlueprintDto }> {
    return await this.requestJson(`/api/teams/${encodeURIComponent(teamId)}`, {
      method: 'PUT',
      body: JSON.stringify(patch),
    });
  }

  public async deleteTeam(teamId: string): Promise<void> {
    await this.requestJson(`/api/teams/${encodeURIComponent(teamId)}`, { method: 'DELETE' });
  }

  public async applyRecommendedSquad(
    squadId: string,
    options?: {
      enableRecommendedPlugins?: boolean;
      pluginOverrides?: Record<string, string[]>;
    },
  ): Promise<{
    readonly squad: RecommendedSquadPresetDto;
    readonly blueprint: WorkflowBlueprintDto;
    readonly updatedAgents: ReadonlyArray<AgentProfileDto>;
  }> {
    return await this.requestJson(`/api/squads/recommended/${encodeURIComponent(squadId)}/apply`, {
      method: 'POST',
      body: JSON.stringify(options ?? { enableRecommendedPlugins: true }),
    });
  }

  public async listAgents(): Promise<{
    readonly agents: ReadonlyArray<AgentProfileDto>;
    readonly evalReports: Readonly<Record<string, AgentEvalReportDto>>;
  }> {
    return await this.requestJson('/api/agents');
  }

  public async saveAgent(profile: Partial<AgentProfileDto>): Promise<AgentProfileDto> {
    const res = await this.requestJson<{ agent: AgentProfileDto }>('/api/agents', {
      method: 'POST',
      body: JSON.stringify(profile),
    });
    return res.agent;
  }

  public async deleteAgent(agentId: string): Promise<void> {
    await this.requestJson(`/api/agents/${encodeURIComponent(agentId)}`, { method: 'DELETE' });
  }

  public async updateAgentStatus(
    agentId: string,
    status: AgentProfileDto['status'],
  ): Promise<AgentProfileDto> {
    const res = await this.requestJson<{ agent: AgentProfileDto }>(
      `/api/agents/${encodeURIComponent(agentId)}/status`,
      { method: 'POST', body: JSON.stringify({ status }) },
    );
    return res.agent;
  }

  public async discoverAgentMcpTools(agentId: string): Promise<{
    readonly tools: ReadonlyArray<{
      readonly qualifiedName: string;
      readonly toolName: string;
      readonly serverName: string;
      readonly description: string;
    }>;
    readonly warnings: ReadonlyArray<string>;
  }> {
    return await this.requestJson(`/api/agents/${encodeURIComponent(agentId)}/mcp/discover`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  public async runAgentPlayground(
    agentId: string,
    input: {
      title: string;
      summary: string;
      requirements: Record<string, string>;
      responsibilityPrompt?: string;
    },
  ): Promise<PlaygroundRunResultDto> {
    return await this.requestJson(`/api/agents/${encodeURIComponent(agentId)}/playground`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  public async runAgentEval(agentId: string): Promise<AgentEvalReportDto> {
    return await this.requestJson(`/api/agents/${encodeURIComponent(agentId)}/eval`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  public async getAgentSkillSuggestions(agentId: string): Promise<{
    readonly lessonCount: number;
    readonly suggestedRuleMarkdown: string;
    readonly suggestedChecklistItems: ReadonlyArray<string>;
  }> {
    return await this.requestJson(`/api/agents/${encodeURIComponent(agentId)}/skill-suggestions`);
  }

  public async applyAgentSkillRefinement(
    agentId: string,
    skillId: string,
  ): Promise<SkillDefinitionDto> {
    const res = await this.requestJson<{ skill: SkillDefinitionDto }>(
      `/api/agents/${encodeURIComponent(agentId)}/apply-skill-refinement`,
      { method: 'POST', body: JSON.stringify({ skillId }) },
    );
    return res.skill;
  }

  public async listKnowledgeBases(): Promise<ReadonlyArray<KnowledgeBaseDto>> {
    const res = await this.requestJson<{ knowledgeBases: ReadonlyArray<KnowledgeBaseDto> }>(
      '/api/knowledge-bases',
    );
    return res.knowledgeBases;
  }

  public async createKnowledgeBase(input: {
    kbId?: string;
    name: string;
    description?: string;
    ownerAgentId?: string | null;
  }): Promise<KnowledgeBaseDto> {
    const res = await this.requestJson<{ knowledgeBase: KnowledgeBaseDto }>(
      '/api/knowledge-bases',
      { method: 'POST', body: JSON.stringify(input) },
    );
    return res.knowledgeBase;
  }

  public async ingestKnowledgeDocument(
    kbId: string,
    input: { title: string; content: string; tags?: ReadonlyArray<string> },
  ): Promise<{ readonly documentId: string; readonly chunkCount: number }> {
    return await this.requestJson(`/api/knowledge-bases/${encodeURIComponent(kbId)}/documents`, {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  public async listSkills(): Promise<ReadonlyArray<SkillDefinitionDto>> {
    const res = await this.requestJson<{ skills: ReadonlyArray<SkillDefinitionDto> }>(
      '/api/skills',
    );
    return res.skills;
  }

  public async saveSkill(input: Partial<SkillDefinitionDto>): Promise<SkillDefinitionDto> {
    const res = await this.requestJson<{ skill: SkillDefinitionDto }>('/api/skills', {
      method: 'POST',
      body: JSON.stringify(input),
    });
    return res.skill;
  }

  public async listWorkflowBlueprints(): Promise<ReadonlyArray<WorkflowBlueprintDto>> {
    const res = await this.requestJson<{ blueprints: ReadonlyArray<WorkflowBlueprintDto> }>(
      '/api/workflows',
    );
    return res.blueprints;
  }

  public async saveWorkflowBlueprint(
    blueprint: Partial<WorkflowBlueprintDto>,
  ): Promise<WorkflowBlueprintDto> {
    const res = await this.requestJson<{ blueprint: WorkflowBlueprintDto }>('/api/workflows', {
      method: 'POST',
      body: JSON.stringify(blueprint),
    });
    return res.blueprint;
  }

  public async bindWorkflowSlots(
    blueprintId: string,
    slotBindings: Record<string, string | null>,
  ): Promise<WorkflowBlueprintDto> {
    const res = await this.requestJson<{ blueprint: WorkflowBlueprintDto }>(
      `/api/workflows/${encodeURIComponent(blueprintId)}/bindings`,
      { method: 'PUT', body: JSON.stringify({ slotBindings }) },
    );
    return res.blueprint;
  }

  public async validateWorkflowBlueprint(
    blueprintId: string,
    requireFullyBound = true,
  ): Promise<{
    readonly valid: boolean;
    readonly runnable: boolean;
    readonly errors: ReadonlyArray<string>;
    readonly unboundSlotIds: ReadonlyArray<string>;
  }> {
    return await this.requestJson(`/api/workflows/${encodeURIComponent(blueprintId)}/validate`, {
      method: 'POST',
      body: JSON.stringify({ requireFullyBound }),
    });
  }

  public async startWorkflowBlueprint(
    blueprintId: string,
    input: {
      title: string;
      summary: string;
      requirements: Record<string, string>;
      teamId?: string;
      teamName?: string;
    },
  ): Promise<DashboardStateDto> {
    const state = await this.requestJson<DashboardStateDto>(
      `/api/workflows/${encodeURIComponent(blueprintId)}/start`,
      { method: 'POST', body: JSON.stringify(input) },
    );
    return this.trackActiveRun(state);
  }

  public async fetchLlmGatewayStatus(): Promise<RuntimeLlmGatewayStatusDto> {
    const res = await this.requestJson<{ status: RuntimeLlmGatewayStatusDto }>(
      '/api/admin/llm-config',
    );
    return res.status;
  }

  public async updateLlmGatewayConfig(input: {
    liveHttpEnabled?: boolean;
    baseUrl?: string;
    apiKey?: string;
    highReasoningModel?: string;
    localModel?: string;
    supportsJsonSchema?: boolean;
    supportsResponseFormat?: boolean;
    runProbe?: boolean;
  }): Promise<{
    readonly status: RuntimeLlmGatewayStatusDto;
    readonly baselineReport?: {
      readonly modelIdentifier: string;
      readonly jsonSchemaAdherencePassed: boolean;
      readonly recommendation: string;
    } | null;
  }> {
    return await this.requestJson('/api/admin/llm-config', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  public async synthesizeBlueprintWithArchitect(input: {
    businessGoal: string;
    blueprintName?: string;
    autoBindReadyAgents?: boolean;
    saveDraft?: boolean;
  }): Promise<{
    readonly blueprint: WorkflowBlueprintDto;
    readonly autoMatchedSlots: ReadonlyArray<{ readonly nodeId: string; readonly agentId: string }>;
    readonly recommendedNewAgents: ReadonlyArray<{
      readonly forNodeId: string;
      readonly slotName: string;
      readonly suggestedAgentId: string;
      readonly suggestedName: string;
      readonly suggestedPersonaPrompt: string;
    }>;
    readonly rationale: string;
  }> {
    return await this.requestJson('/api/architect/synthesize', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  }

  public async autoOptimizeAgentSkill(
    agentId: string,
    targetSkillId: string,
    autoApply = true,
  ): Promise<{
    readonly accepted: boolean;
    readonly applied: boolean;
    readonly deltaPassRate: number;
    readonly diagnosis: string;
    readonly baselineReport: AgentEvalReportDto;
    readonly candidateReport: AgentEvalReportDto;
  }> {
    return await this.requestJson(`/api/agents/${encodeURIComponent(agentId)}/auto-optimize`, {
      method: 'POST',
      body: JSON.stringify({ targetSkillId, autoApply }),
    });
  }
}
