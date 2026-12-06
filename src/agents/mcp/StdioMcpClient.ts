/**
 * @file StdioMcpClient.ts
 * @description 真实 `stdio` 传输层的 MCP（Model Context Protocol）子进程托管客户端（Harness 原语 #1）。
 *
 * 支持标准 JSON-RPC 2.0 换行分隔帧（NDJSON）：
 * - 拉起外部 MCP 进程（如 `npx @modelcontextprotocol/server-filesystem` 或本地 Node/Python MCP 脚本）；
 * - 执行 `initialize` 握手、`tools/list` 工具发现与 `tools/call` 执行；
 * - 带单次调用超时熔断与进程生命周期安全回收（dispose）。
 */

import { spawn, type ChildProcess } from 'node:child_process';
import * as readline from 'node:readline';

interface PendingRpc {
  readonly resolve: (value: Record<string, unknown>) => void;
  readonly reject: (error: Error) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

export class StdioMcpClient {
  public readonly serverId: string;
  private readonly command: string;
  private readonly args: ReadonlyArray<string>;
  private readonly env: Readonly<Record<string, string>>;
  private readonly defaultTimeoutMs: number;
  private child: ChildProcess | null = null;
  private initialized = false;
  private nextId = 1;
  private readonly pending = new Map<number, PendingRpc>();

  public constructor(params: {
    serverId: string;
    command: string;
    args?: ReadonlyArray<string>;
    env?: Readonly<Record<string, string>>;
    timeoutMs?: number;
  }) {
    this.serverId = params.serverId;
    this.command = params.command;
    this.args = [...(params.args ?? [])];
    this.env = { ...(params.env ?? {}) };
    this.defaultTimeoutMs = params.timeoutMs ?? 10000;
  }

  public isRunning(): boolean {
    return this.child !== null && !this.child.killed && this.child.exitCode === null;
  }

  private async ensureStarted(): Promise<void> {
    if (this.isRunning() && this.initialized) {
      return;
    }
    this.dispose();

    const child = spawn(this.command, [...this.args], {
      env: { ...process.env, ...this.env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    this.child = child;

    const rl = readline.createInterface({ input: child.stdout! });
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
      if (typeof msg.id === 'number') {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          clearTimeout(entry.timer);
          if (msg.error) {
            const errObj = msg.error as { message?: string };
            entry.reject(new Error(errObj.message ?? JSON.stringify(msg.error)));
          } else {
            entry.resolve((msg.result as Record<string, unknown>) ?? {});
          }
        }
      }
    });

    child.on('exit', (code) => {
      for (const [id, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(new Error(`stdio MCP [${this.serverId}] 子进程提前退出 (code=${code})`));
        this.pending.delete(id);
      }
      this.child = null;
      this.initialized = false;
    });

    await this.sendRaw('initialize', {
      protocolVersion: '2024-11-05',
      capabilities: {},
      clientInfo: { name: 'agentic-sdlc-os', version: '2.0.0' },
    });
    // 发送标准 initialized 通知（无 id）
    child.stdin?.write(
      `${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} })}\n`,
    );
    this.initialized = true;
  }

  private sendRaw(
    method: string,
    params: Record<string, unknown>,
    timeoutMs = this.defaultTimeoutMs,
  ): Promise<Record<string, unknown>> {
    if (!this.child || !this.child.stdin) {
      return Promise.reject(new Error(`stdio MCP [${this.serverId}] 未启动`));
    }
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`stdio MCP [${this.serverId}] 方法 ${method} 调用超时 (${timeoutMs}ms)`));
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.child!.stdin!.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    });
  }

  public async listTools(): Promise<
    ReadonlyArray<{
      readonly name: string;
      readonly description: string;
      readonly inputSchema?: Record<string, unknown>;
    }>
  > {
    await this.ensureStarted();
    const res = await this.sendRaw('tools/list', {});
    const rawTools = Array.isArray(res.tools) ? (res.tools as Array<Record<string, unknown>>) : [];
    return rawTools
      .filter((t) => typeof t.name === 'string' && t.name.length > 0)
      .map((t) => ({
        name: String(t.name),
        description: String(t.description ?? ''),
        inputSchema:
          t.inputSchema && typeof t.inputSchema === 'object'
            ? (t.inputSchema as Record<string, unknown>)
            : { type: 'object', properties: {} },
      }));
  }

  public async callTool(toolName: string, args: Record<string, unknown>): Promise<string> {
    await this.ensureStarted();
    const res = await this.sendRaw('tools/call', { name: toolName, arguments: args });
    if (res.isError === true) {
      const errText = Array.isArray(res.content)
        ? (res.content as Array<{ text?: string }>).map((c) => c.text ?? '').join('\n')
        : 'MCP tool returned error';
      throw new Error(errText || 'MCP tool returned error');
    }
    const content = Array.isArray(res.content)
      ? (res.content as Array<{ type?: string; text?: string }>)
          .filter((c) => c.type === 'text' && typeof c.text === 'string')
          .map((c) => c.text!)
          .join('\n')
      : '';
    return content || JSON.stringify(res);
  }

  public dispose(): void {
    for (const [id, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(new Error(`stdio MCP [${this.serverId}] 已释放关闭`));
      this.pending.delete(id);
    }
    if (this.child) {
      try {
        this.child.kill();
      } catch {
        // ignore
      }
      this.child = null;
    }
    this.initialized = false;
  }
}
