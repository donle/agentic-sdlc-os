/**
 * @file AgentMcpManager.ts
 * @description 按 Agent 独立隔离的 MCP（Model Context Protocol）工具发现与调用管理器（Phase 2）。
 *
 * 与旧版全局共享 `ToolRegistry` 的区别：
 * 1. 每个 Agent 仅可发现并调用自身 `AgentProfile.mcpServers` 声明的工具，物理隔离；
 * 2. 支持标准 JSON-RPC 2.0 `tools/list` 自动发现与 `tools/call` 执行；
 * 3. 支持内置/进程内注册的虚拟 MCP Server（如 `LocalSandboxMcpServer` 与测试 Mock 传输），零网络依赖即可验证；
 * 4. 强制经过工具白名单、`readOnlyOnly` 只读保护、`PayloadDesensitizer` 脱敏与 `ToolCallLoopGuard` 防死循环守卫。
 */

import type { AgentMcpServerConfig, AgentProfile } from '../../domain/agentProfile.ts';
import { PayloadDesensitizer } from '../../patterns/ModelRouterGateway.ts';
import { ToolCallLoopGuard } from '../context/ToolRegistry.ts';
import { StdioMcpClient } from './StdioMcpClient.ts';

export interface McpDiscoveredTool {
  readonly serverId: string;
  readonly serverName: string;
  readonly toolName: string;
  /** 唯一全限定名：mcp__<serverId>__<toolName> */
  readonly qualifiedName: string;
  readonly description: string;
  readonly inputSchema: Record<string, unknown>;
}

export interface McpToolInvocationResult {
  readonly ok: boolean;
  readonly qualifiedName: string;
  readonly content: string;
  readonly truncated: boolean;
  readonly deduplicated: boolean;
  readonly error?: string;
}

export interface InProcessMcpHandler {
  listTools(): Promise<
    ReadonlyArray<{
      readonly name: string;
      readonly description: string;
      readonly inputSchema?: Record<string, unknown>;
    }>
  >;
  callTool(toolName: string, args: Record<string, unknown>): Promise<string>;
}

export type HttpJsonRpcTransport = (
  url: string,
  payload: Record<string, unknown>,
  headers: Record<string, string>,
  timeoutMs: number,
) => Promise<unknown>;

const WRITE_TOOL_NAME_PATTERN =
  /(?:^|_|-)(delete|drop|remove|write|update|create|mutate|exec|execute|run_command|shell|patch|commit|push)(?:$|_|-)/i;

export class AgentMcpManager {
  private readonly inProcessHandlers = new Map<string, InProcessMcpHandler>();
  private readonly stdioClients = new Map<string, StdioMcpClient>();
  private readonly discoveredCache = new Map<string, ReadonlyArray<McpDiscoveredTool>>();
  private readonly loopGuard: ToolCallLoopGuard;
  private readonly desensitizer = new PayloadDesensitizer();
  private readonly httpTransport: HttpJsonRpcTransport;

  public constructor(options?: {
    maxCallsPerScope?: number;
    maxCharsPerResult?: number;
    httpTransport?: HttpJsonRpcTransport;
  }) {
    this.loopGuard = new ToolCallLoopGuard({
      maxCallsPerStage: options?.maxCallsPerScope ?? 96,
      maxCharsPerResult: options?.maxCharsPerResult ?? 16000,
    });
    this.httpTransport =
      options?.httpTransport ??
      (async (url, payload, headers, timeoutMs) => {
        const res = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) {
          throw new Error(`MCP HTTP ${res.status}`);
        }
        return (await res.json()) as unknown;
      });
  }

  /** 注册进程内 MCP 服务器（供受控本地沙箱 MCP 或单元测试使用） */
  public registerInProcessServer(serverIdOrEndpoint: string, handler: InProcessMcpHandler): void {
    this.inProcessHandlers.set(serverIdOrEndpoint, handler);
  }

  public clearDiscoveryCache(serverId?: string): void {
    if (!serverId) {
      this.discoveredCache.clear();
      return;
    }
    this.discoveredCache.delete(serverId);
  }

  public clearScopeGuard(scopePrefix: string): void {
    this.loopGuard.clearScopePrefix(scopePrefix);
  }

  /**
   * 发现指定 Agent 可用的全部 MCP 工具（严格过滤白名单与 readOnlyOnly 策略）。
   */
  public async discoverToolsForAgent(
    profile: Pick<AgentProfile, 'agentId' | 'mcpServers'>,
    options?: { forceRefresh?: boolean },
  ): Promise<{
    readonly tools: ReadonlyArray<McpDiscoveredTool>;
    readonly warnings: ReadonlyArray<string>;
  }> {
    const tools: McpDiscoveredTool[] = [];
    const warnings: string[] = [];

    for (const server of profile.mcpServers) {
      try {
        const rawTools = await this.discoverToolsForServer(server, options?.forceRefresh === true);
        const filtered = rawTools.filter((t) => this.isToolAllowedByPolicy(server, t.toolName));
        tools.push(...filtered);
      } catch (err) {
        warnings.push(
          `MCP [${server.name || server.serverId}] 工具发现失败: ${err instanceof Error ? err.message.slice(0, 140) : String(err)}`,
        );
      }
    }

    return { tools, warnings };
  }

  /**
   * 为指定 Agent 调用单个 MCP 工具（强制归属校验 + 策略校验 + 脱敏 + 防死循环守卫）。
   */
  public async callToolForAgent(params: {
    profile: Pick<AgentProfile, 'agentId' | 'mcpServers'>;
    qualifiedName: string;
    args: Record<string, unknown>;
    scopeKey: string;
  }): Promise<McpToolInvocationResult> {
    const parsedName = this.parseQualifiedName(params.qualifiedName);
    if (!parsedName) {
      return {
        ok: false,
        qualifiedName: params.qualifiedName,
        content: '',
        truncated: false,
        deduplicated: false,
        error: `非法的 MCP 工具名格式: ${params.qualifiedName}`,
      };
    }

    const server = params.profile.mcpServers.find((s) => s.serverId === parsedName.serverId);
    if (!server) {
      return {
        ok: false,
        qualifiedName: params.qualifiedName,
        content: '',
        truncated: false,
        deduplicated: false,
        error: `权限拒绝：Agent [${params.profile.agentId}] 未绑定 MCP 服务器 [${parsedName.serverId}]`,
      };
    }

    if (!this.isToolAllowedByPolicy(server, parsedName.toolName)) {
      return {
        ok: false,
        qualifiedName: params.qualifiedName,
        content: '',
        truncated: false,
        deduplicated: false,
        error: `策略拒绝：MCP 工具 [${parsedName.toolName}] 不在 Agent [${params.profile.agentId}] 允许白名单或违反只读策略`,
      };
    }

    const sanitizedArgsJson = this.desensitizer.desensitize(
      JSON.stringify(params.args),
    ).sanitizedText;
    const sanitizedArgs = JSON.parse(sanitizedArgsJson) as Record<string, unknown>;

    const isMutatingTool = WRITE_TOOL_NAME_PATTERN.test(parsedName.toolName);
    const isStatefulTool =
      isMutatingTool ||
      parsedName.toolName.includes('run_sandbox_test') ||
      parsedName.toolName.includes('run_all_sandbox_tests');

    const guard = this.loopGuard.checkCall(params.scopeKey, params.qualifiedName, sanitizedArgs, {
      skipDedup: isStatefulTool,
    });
    if (!guard.allowed) {
      if (guard.deduplicated) {
        return {
          ok: true,
          qualifiedName: params.qualifiedName,
          content: guard.cachedResult,
          truncated: false,
          deduplicated: true,
        };
      }
      return {
        ok: false,
        qualifiedName: params.qualifiedName,
        content: '',
        truncated: false,
        deduplicated: false,
        error: `触发防死循环调用预算上限 (${params.scopeKey})，已阻断工具 [${params.qualifiedName}]`,
      };
    }

    try {
      const rawOutput = await this.invokeServerTool(server, parsedName.toolName, sanitizedArgs);
      const desensitizedOutput = this.desensitizer.desensitize(rawOutput).sanitizedText;
      const recorded = this.loopGuard.recordResult(
        params.scopeKey,
        params.qualifiedName,
        sanitizedArgs,
        desensitizedOutput,
        { skipDedup: isStatefulTool },
      );
      if (isMutatingTool) {
        this.loopGuard.invalidateCachedResultsForScope(params.scopeKey);
      }
      return {
        ok: true,
        qualifiedName: params.qualifiedName,
        content: recorded.content,
        truncated: recorded.truncated,
        deduplicated: false,
      };
    } catch (err) {
      return {
        ok: false,
        qualifiedName: params.qualifiedName,
        content: '',
        truncated: false,
        deduplicated: false,
        error: `MCP 调用异常: ${err instanceof Error ? err.message.slice(0, 180) : String(err)}`,
      };
    }
  }

  private isToolAllowedByPolicy(server: AgentMcpServerConfig, toolName: string): boolean {
    if (server.allowedTools && server.allowedTools.length > 0) {
      if (!server.allowedTools.includes(toolName)) {
        return false;
      }
    }
    if (server.readOnlyOnly && WRITE_TOOL_NAME_PATTERN.test(toolName)) {
      return false;
    }
    return true;
  }

  private parseQualifiedName(
    qualifiedName: string,
  ): { readonly serverId: string; readonly toolName: string } | null {
    const match = qualifiedName.match(/^mcp__([^_][^]*?)__(.+)$/);
    if (!match) {
      return null;
    }
    return { serverId: match[1], toolName: match[2] };
  }

  private resolveInProcessHandler(server: AgentMcpServerConfig): InProcessMcpHandler | undefined {
    return (
      this.inProcessHandlers.get(server.serverId) ??
      this.inProcessHandlers.get(server.endpointOrCommand)
    );
  }

  public disposeAllStdioClients(): void {
    for (const client of this.stdioClients.values()) {
      client.dispose();
    }
    this.stdioClients.clear();
  }

  private getOrCreateStdioClient(server: AgentMcpServerConfig): StdioMcpClient {
    const key = `${server.serverId}::${server.endpointOrCommand}::${(server.args ?? []).join(' ')}`;
    const existing = this.stdioClients.get(key);
    if (existing) {
      return existing;
    }
    const client = new StdioMcpClient({
      serverId: server.serverId,
      command: server.endpointOrCommand,
      args: server.args,
      timeoutMs: server.timeoutMs,
    });
    this.stdioClients.set(key, client);
    return client;
  }

  private async discoverToolsForServer(
    server: AgentMcpServerConfig,
    forceRefresh: boolean,
  ): Promise<ReadonlyArray<McpDiscoveredTool>> {
    const cacheKey = `${server.serverId}::${server.endpointOrCommand}`;
    if (!forceRefresh && this.discoveredCache.has(cacheKey)) {
      return this.discoveredCache.get(cacheKey)!;
    }

    const inProc = this.resolveInProcessHandler(server);
    let list: ReadonlyArray<{
      readonly name: string;
      readonly description: string;
      readonly inputSchema?: Record<string, unknown>;
    }>;

    if (inProc) {
      list = await inProc.listTools();
    } else if (server.transport === 'stdio') {
      const client = this.getOrCreateStdioClient(server);
      list = await client.listTools();
    } else if (server.transport === 'http') {
      const headers = this.buildAuthHeaders(server);
      const raw = (await this.httpTransport(
        server.endpointOrCommand,
        { jsonrpc: '2.0', id: Date.now(), method: 'tools/list', params: {} },
        headers,
        server.timeoutMs ?? 8000,
      )) as {
        result?: {
          tools?: Array<{
            name?: string;
            description?: string;
            inputSchema?: Record<string, unknown>;
          }>;
        };
        error?: { message?: string };
      };
      if (raw?.error) {
        throw new Error(raw.error.message ?? 'tools/list error');
      }
      list = (raw?.result?.tools ?? [])
        .filter((t) => Boolean(t?.name))
        .map((t) => ({
          name: String(t.name),
          description: String(t.description ?? ''),
          inputSchema: t.inputSchema ?? { type: 'object', properties: {} },
        }));
    } else {
      throw new Error(`stdio MCP [${server.serverId}] 需通过注册处理器或 HTTP 桥接接入`);
    }

    const discovered: McpDiscoveredTool[] = list.map((item) => ({
      serverId: server.serverId,
      serverName: server.name,
      toolName: item.name,
      qualifiedName: `mcp__${server.serverId}__${item.name}`,
      description: item.description || `${server.name} 工具 ${item.name}`,
      inputSchema: item.inputSchema ?? { type: 'object', properties: {} },
    }));
    this.discoveredCache.set(cacheKey, discovered);
    return discovered;
  }

  private async invokeServerTool(
    server: AgentMcpServerConfig,
    toolName: string,
    args: Record<string, unknown>,
  ): Promise<string> {
    const inProc = this.resolveInProcessHandler(server);
    if (inProc) {
      return await inProc.callTool(toolName, args);
    }
    if (server.transport === 'stdio') {
      const client = this.getOrCreateStdioClient(server);
      return await client.callTool(toolName, args);
    }
    if (server.transport !== 'http') {
      throw new Error(`不支持的 MCP 传输协议: ${server.transport}`);
    }
    const headers = this.buildAuthHeaders(server);
    const raw = (await this.httpTransport(
      server.endpointOrCommand,
      {
        jsonrpc: '2.0',
        id: Date.now(),
        method: 'tools/call',
        params: { name: toolName, arguments: args },
      },
      headers,
      server.timeoutMs ?? 10000,
    )) as {
      result?: { content?: Array<{ type?: string; text?: string }>; isError?: boolean };
      error?: { message?: string };
    };
    if (raw?.error) {
      throw new Error(raw.error.message ?? 'tools/call error');
    }
    if (raw?.result?.isError) {
      throw new Error(
        (raw.result.content ?? []).map((c) => c.text ?? '').join('\n') || 'MCP tool returned error',
      );
    }
    const text = (raw?.result?.content ?? [])
      .filter((c) => c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text!)
      .join('\n');
    return text || JSON.stringify(raw?.result ?? {});
  }

  private buildAuthHeaders(server: AgentMcpServerConfig): Record<string, string> {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const envName = server.authEnvKey?.trim();
    const token = envName ? process.env[envName] : process.env.MCP_AUTH_TOKEN;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
    return headers;
  }
}
