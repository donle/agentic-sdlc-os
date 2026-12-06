/**
 * @file AcpRuntimeAdapter.ts
 * @description 可选扩展点：ACP（Agent Client Protocol，JSON-RPC 2.0）外部 Agent 运行时适配器（Phase 3/6b）。
 *
 * 协议对齐：
 * 1. `initialize` 能力握手；
 * 2. `session/new` 传入隔离工作区 `cwd` 与该 Agent 专属 `mcpServers[]`；
 * 3. `session/prompt` 下发任务并监听 `session/update`（转发前端实时流）与 `session/request_permission`（接入 RBAC/门禁审批）；
 * 4. 当 `profile.runtime.enforceLocalGateway !== false` 时，强制通过环境变量将外部子进程的模型端点劫持回本地脱敏网关。
 */

import { spawn } from 'node:child_process';
import * as readline from 'node:readline';

import { ModelRoutingTier } from '../../domain/enums.ts';
import type { ModelRouterGateway } from '../../patterns/ModelRouterGateway.ts';
import type {
  AgentRuntimeExecuteRequest,
  AgentRuntimeExecuteResult,
  AgentRuntimeTraceStep,
  IAgentRuntime,
} from './IAgentRuntime.ts';

export interface AcpJsonRpcTransport {
  sendRequest(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>>;
  onNotification(handler: (method: string, params: Record<string, unknown>) => void): void;
  onServerRequest(
    handler: (method: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>,
  ): void;
  close(): Promise<void>;
}

export type AcpTransportFactory = (params: {
  readonly command: string;
  readonly args: ReadonlyArray<string>;
  readonly cwd: string;
  readonly env: Readonly<Record<string, string>>;
}) => Promise<AcpJsonRpcTransport>;

class StdioAcpTransport implements AcpJsonRpcTransport {
  private readonly child: ReturnType<typeof spawn>;
  private readonly pending = new Map<
    number,
    { resolve: (v: Record<string, unknown>) => void; reject: (e: Error) => void }
  >();
  private nextId = 1;
  private notifHandler: ((method: string, params: Record<string, unknown>) => void) | null = null;
  private serverReqHandler:
    ((method: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>) | null =
    null;

  public constructor(params: {
    command: string;
    args: ReadonlyArray<string>;
    cwd: string;
    env: Readonly<Record<string, string>>;
  }) {
    this.child = spawn(params.command, [...params.args], {
      cwd: params.cwd,
      env: { ...process.env, ...params.env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const rl = readline.createInterface({ input: this.child.stdout! });
    rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) {
        return;
      }
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(trimmed) as Record<string, unknown>;
      } catch {
        return;
      }
      if (typeof msg.id === 'number' && !msg.method) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(JSON.stringify(msg.error)));
          } else {
            entry.resolve((msg.result as Record<string, unknown>) ?? {});
          }
        }
      } else if (typeof msg.method === 'string' && msg.id !== undefined) {
        const reqId = msg.id;
        const reqParams = (msg.params as Record<string, unknown>) ?? {};
        void Promise.resolve(
          this.serverReqHandler ? this.serverReqHandler(msg.method, reqParams) : { granted: false },
        ).then((result) => {
          this.child.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', id: reqId, result })}\n`);
        });
      } else if (typeof msg.method === 'string') {
        this.notifHandler?.(msg.method, (msg.params as Record<string, unknown>) ?? {});
      }
    });
  }

  public sendRequest(
    method: string,
    params: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.child.stdin?.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  public onNotification(handler: (method: string, params: Record<string, unknown>) => void): void {
    this.notifHandler = handler;
  }

  public onServerRequest(
    handler: (method: string, params: Record<string, unknown>) => Promise<Record<string, unknown>>,
  ): void {
    this.serverReqHandler = handler;
  }

  public async close(): Promise<void> {
    this.child.kill();
  }
}

export class AcpRuntimeAdapter implements IAgentRuntime {
  public readonly runtimeType = 'acp' as const;
  private readonly modelRouter: ModelRouterGateway;
  private readonly transportFactory: AcpTransportFactory;

  public constructor(deps: {
    modelRouter: ModelRouterGateway;
    transportFactory?: AcpTransportFactory;
  }) {
    this.modelRouter = deps.modelRouter;
    this.transportFactory =
      deps.transportFactory ?? (async (params) => new StdioAcpTransport(params));
  }

  /** 构造受控环境变量：默认将外部 ACP 进程的模型端点强制路由回本地脱敏网关 */
  public buildControlledEnv(request: AgentRuntimeExecuteRequest): Record<string, string> {
    const env: Record<string, string> = {};
    if (request.profile.runtime.enforceLocalGateway !== false) {
      const endpoint = this.modelRouter.resolveEndpoint(
        request.profile.modelPolicy.primaryTier ?? ModelRoutingTier.PRIVACY_SENSITIVE_LOCAL,
      );
      const base = `${endpoint.baseUrl.replace(/\/$/, '')}/v1`;
      env.OPENAI_BASE_URL = base;
      env.ANTHROPIC_BASE_URL = endpoint.baseUrl.replace(/\/$/, '');
      env.AGY_ENFORCED_MODEL = endpoint.modelIdentifier;
    }
    return env;
  }

  public async execute(request: AgentRuntimeExecuteRequest): Promise<AgentRuntimeExecuteResult> {
    const command = request.profile.runtime.acpCommand?.trim();
    if (!command) {
      throw new Error(`ACP Agent [${request.profile.agentId}] 缺少 runtime.acpCommand 配置`);
    }
    const cwd = request.workingDir ?? process.cwd();
    const controlledEnv = this.buildControlledEnv(request);
    const transport = await this.transportFactory({
      command,
      args: request.profile.runtime.acpArgs ?? [],
      cwd,
      env: controlledEnv,
    });

    const trace: AgentRuntimeTraceStep[] = [];
    const toolsInvoked: string[] = [];
    const streamedChunks: string[] = [];
    const startMs = Date.now();

    transport.onNotification((method, params) => {
      if (method === 'session/update') {
        const text = String(params.text ?? params.headline ?? '');
        if (text) {
          streamedChunks.push(text);
          request.onProgress?.(`[ACP:${request.profile.name}] ${text}`, params);
        }
        if (typeof params.toolName === 'string') {
          toolsInvoked.push(params.toolName);
        }
        trace.push({
          stepIndex: trace.length + 1,
          kind: params.toolName ? 'TOOL_CALL' : 'PLAN',
          title: text || `ACP 事件: ${method}`,
          toolName: typeof params.toolName === 'string' ? params.toolName : undefined,
          durationMs: Date.now() - startMs,
        });
      }
    });

    transport.onServerRequest(async (method, params) => {
      if (method === 'session/request_permission') {
        const toolName = String(params.toolName ?? params.action ?? 'unknown_action');
        const args = (params.args as Record<string, unknown>) ?? {};
        const decision = request.onPermissionCheck
          ? await request.onPermissionCheck({
              toolName,
              args,
              reason: String(params.reason ?? `ACP Agent 请求执行 ${toolName}`),
            })
          : { allowed: false, reason: '未配置审批处理器，默认拒绝高危操作' };
        trace.push({
          stepIndex: trace.length + 1,
          kind: 'PERMISSION',
          title: `ACP 权限请求 [${toolName}] → ${decision.allowed ? '放行' : '拒绝'}`,
          toolName,
          resultSummary: decision.reason,
          durationMs: Date.now() - startMs,
        });
        return { granted: decision.allowed, reason: decision.reason ?? '' };
      }
      return { ok: false };
    });

    try {
      await transport.sendRequest('initialize', {
        protocolVersion: '1',
        clientInfo: { name: 'agentic-sdlc-os', version: '2.0.0' },
      });

      const sessionRes = await transport.sendRequest('session/new', {
        cwd,
        mcpServers: request.profile.mcpServers.map((m) => ({
          id: m.serverId,
          name: m.name,
          transport: m.transport,
          endpointOrCommand: m.endpointOrCommand,
          args: m.args ?? [],
        })),
      });
      const sessionId = String(sessionRes.sessionId ?? '');

      const promptRes = await transport.sendRequest('session/prompt', {
        sessionId,
        prompt: JSON.stringify({
          slotId: request.nodeId,
          slotName: request.slotName,
          responsibility: request.responsibilityPrompt,
          persona: request.profile.personaSystemPrompt,
          proposal: request.proposal.toSerializableRecord(),
          humanDirective: request.humanFeedbackDirective,
          outputSchema: request.outputSchema,
        }),
      });

      const rawContent =
        typeof promptRes.content === 'string' && promptRes.content.trim().length > 0
          ? promptRes.content
          : streamedChunks.join('\n');
      const tokensConsumed = Number(promptRes.tokensConsumed ?? Math.ceil(rawContent.length / 3));

      trace.push({
        stepIndex: trace.length + 1,
        kind: 'FINAL',
        title: `ACP 会话 [${sessionId}] 执行完成`,
        durationMs: Date.now() - startMs,
        tokensUsed: tokensConsumed,
      });

      return {
        rawContent,
        tokensConsumed,
        costUsd: Number(((tokensConsumed / 1000) * 0.001).toFixed(6)),
        usageEstimated: promptRes.tokensConsumed === undefined,
        usedLiveGateway: true,
        modelIdentifier: `acp:${command}`,
        trace,
        toolsInvoked,
        loadedSkills: [...request.profile.skillIds],
        kbHitsCount: 0,
      };
    } finally {
      await transport.close();
    }
  }
}
