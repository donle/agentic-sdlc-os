/**
 * @file LocalSandboxMcpServer.ts
 * @description 受控本地沙箱 MCP 服务器（Harness 原语 #2）：
 * 将隔离工作区的文件浏览、读取、写入、关键词搜索与受控 `node --test` 单测执行
 * 封装为标准进程内 MCP Server（实现 `InProcessMcpHandler`），严格执行路径越狱拦截与静态安全检查。
 */

import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

import type { InProcessMcpHandler } from './AgentMcpManager.ts';

const FORBIDDEN_WRITE_PATTERNS: ReadonlyArray<{ readonly label: string; readonly regex: RegExp }> =
  [
    { label: 'eval()', regex: /\beval\s*\(/ },
    { label: 'new Function()', regex: /\bnew\s+Function\s*\(/ },
  ];

export class LocalSandboxMcpServer implements InProcessMcpHandler {
  private readonly rootDir: string;
  private readonly allowWrite: boolean;
  private readonly allowTestExec: boolean;

  public constructor(params: { rootDir: string; allowWrite?: boolean; allowTestExec?: boolean }) {
    this.rootDir = path.resolve(params.rootDir);
    this.allowWrite = params.allowWrite ?? true;
    this.allowTestExec = params.allowTestExec ?? true;
    if (!fs.existsSync(this.rootDir)) {
      fs.mkdirSync(this.rootDir, { recursive: true });
    }
  }

  private resolveWorkspaceRoot(workspaceDir?: unknown): string {
    const rel = String(workspaceDir ?? '').trim();
    if (!rel || rel === '.') {
      return this.rootDir;
    }
    const base = path.resolve(this.rootDir, rel);
    const prefix = this.rootDir.endsWith(path.sep) ? this.rootDir : `${this.rootDir}${path.sep}`;
    if (base !== this.rootDir && !base.startsWith(prefix)) {
      throw new Error(`路径越界拦截：禁止将工作区定位到沙箱外 [${rel}]`);
    }
    return base;
  }

  private resolveSafePath(relativePath: string, workspaceDir?: unknown): string {
    const wsRoot = this.resolveWorkspaceRoot(workspaceDir);
    const cleanRel = String(relativePath ?? '').trim() || '.';
    const full = path.resolve(wsRoot, cleanRel);
    const prefix = wsRoot.endsWith(path.sep) ? wsRoot : `${wsRoot}${path.sep}`;
    if (full !== wsRoot && !full.startsWith(prefix)) {
      throw new Error(`路径越界拦截：禁止访问沙箱根目录之外的路径 [${relativePath}]`);
    }
    return full;
  }

  public async listTools(): Promise<
    ReadonlyArray<{
      readonly name: string;
      readonly description: string;
      readonly inputSchema?: Record<string, unknown>;
    }>
  > {
    const tools: Array<{
      readonly name: string;
      readonly description: string;
      readonly inputSchema: Record<string, unknown>;
    }> = [
      {
        name: 'list_files',
        description: '列出隔离沙箱工作区内的相对文件路径列表。',
        inputSchema: {
          type: 'object',
          properties: { dir: { type: 'string', description: '相对目录，默认 .' } },
        },
      },
      {
        name: 'read_file',
        description:
          '读取隔离沙箱内指定文件的文本内容，支持传入 startLine/endLine（1-based）精准分段读取以免超长截断。',
        inputSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: '相对文件路径' },
            startLine: { type: 'integer', description: '起始行号（1-based，可选）' },
            endLine: { type: 'integer', description: '结束行号（1-based，包含，可选）' },
            maxChars: { type: 'integer', description: '最多返回字符数，默认 12000' },
          },
          required: ['path'],
        },
      },
      {
        name: 'grep_files',
        description: '在隔离沙箱内按关键词搜索匹配的文件和行号。',
        inputSchema: {
          type: 'object',
          properties: { query: { type: 'string', description: '搜索子串' } },
          required: ['query'],
        },
      },
    ];

    if (this.allowWrite) {
      tools.push({
        name: 'write_file',
        description: '在隔离沙箱内新建或更新源码/测试文件（自动执行静态危险函数扫描）。',
        inputSchema: {
          type: 'object',
          properties: {
            path: { type: 'string', description: '相对文件路径' },
            content: { type: 'string', description: '完整文件内容' },
          },
          required: ['path', 'content'],
        },
      });
    }

    if (this.allowTestExec) {
      tools.push(
        {
          name: 'run_sandbox_test',
          description: '在隔离沙箱内受控运行 `node --test` 验证指定单测文件并返回通过/失败输出。',
          inputSchema: {
            type: 'object',
            properties: {
              testFile: { type: 'string', description: '沙箱内测试文件相对路径' },
            },
            required: ['testFile'],
          },
        },
        {
          name: 'run_all_sandbox_tests',
          description:
            '在当前任务沙箱工作区自动发现并执行全部测试文件 (`tests/**/*.spec.{ts,js,mjs}`)，返回通过状态与完整测试输出。',
          inputSchema: {
            type: 'object',
            properties: {
              workspaceDir: { type: 'string', description: '可选相对工作区路径，默认由系统注入' },
            },
          },
        },
      );
    }

    return tools;
  }

  public async callTool(toolName: string, args: Record<string, unknown>): Promise<string> {
    const wsRoot = this.resolveWorkspaceRoot(args.workspaceDir);

    if (toolName === 'list_files') {
      const target = this.resolveSafePath(String(args.dir ?? '.'), args.workspaceDir);
      const collected: string[] = [];
      const fileDetails: Array<{ path: string; sizeBytes: number; lineCount: number }> = [];
      const walk = (dir: string): void => {
        if (!fs.existsSync(dir)) {
          return;
        }
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (entry.name.startsWith('.') || entry.name === 'node_modules') {
            continue;
          }
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(full);
          } else {
            const relPath = path.relative(wsRoot, full).replace(/\\/g, '/');
            const stat = fs.statSync(full);
            const rawText = fs.readFileSync(full, 'utf-8');
            collected.push(relPath);
            fileDetails.push({
              path: relPath,
              sizeBytes: stat.size,
              lineCount: rawText.length === 0 ? 0 : rawText.split('\n').length,
            });
          }
        }
      };
      walk(target);
      return JSON.stringify({
        root: path.basename(wsRoot),
        files: collected.sort(),
        fileDetails: fileDetails.sort((a, b) => a.path.localeCompare(b.path)),
      });
    }

    if (toolName === 'read_file') {
      const relPath = String(args.path ?? '');
      const target = this.resolveSafePath(relPath, args.workspaceDir);
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        throw new Error(`文件不存在: ${relPath}`);
      }
      const maxChars = Math.max(200, Number(args.maxChars ?? 12000));
      const raw = fs.readFileSync(target, 'utf-8');
      const lines = raw.split('\n');
      const hasLineSlice = args.startLine !== undefined || args.endLine !== undefined;
      if (hasLineSlice) {
        const startLine = Math.max(1, Math.floor(Number(args.startLine ?? 1)));
        const endLine = Math.min(
          lines.length,
          Math.max(startLine, Math.floor(Number(args.endLine ?? lines.length))),
        );
        const sliced = lines.slice(startLine - 1, endLine).join('\n');
        const body =
          sliced.length > maxChars
            ? `${sliced.slice(0, maxChars)}\n...[切片已截断，总长 ${sliced.length} 字符]`
            : sliced;
        return JSON.stringify({
          path: relPath,
          totalLines: lines.length,
          startLine,
          endLine,
          content: body,
        });
      }
      return raw.length > maxChars
        ? `${raw.slice(0, maxChars)}\n...[已截断，总长 ${raw.length} 字符，共 ${lines.length} 行；可传 startLine/endLine 分段读取]`
        : raw;
    }

    if (toolName === 'grep_files') {
      const q = String(args.query ?? '').trim();
      if (!q) {
        return JSON.stringify({ matches: [] });
      }
      const matches: Array<{ file: string; line: number; text: string }> = [];
      const walk = (dir: string): void => {
        if (!fs.existsSync(dir)) {
          return;
        }
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (entry.name.startsWith('.') || entry.name === 'node_modules') {
            continue;
          }
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walk(full);
          } else if (matches.length < 40) {
            const lines = fs.readFileSync(full, 'utf-8').split('\n');
            lines.forEach((ln, idx) => {
              if (ln.includes(q) && matches.length < 40) {
                matches.push({
                  file: path.relative(wsRoot, full).replace(/\\/g, '/'),
                  line: idx + 1,
                  text: ln.trim().slice(0, 160),
                });
              }
            });
          }
        }
      };
      walk(wsRoot);
      return JSON.stringify({ query: q, matches });
    }

    if (toolName === 'write_file') {
      if (!this.allowWrite) {
        throw new Error('当前沙箱处于只读模式，禁止 write_file');
      }
      const rel = String(args.path ?? '').trim();
      const content = String(args.content ?? '');
      for (const rule of FORBIDDEN_WRITE_PATTERNS) {
        if (rule.regex.test(content)) {
          throw new Error(`静态安全扫描拦截：禁止在沙箱代码中使用 ${rule.label}`);
        }
      }
      const target = this.resolveSafePath(rel, args.workspaceDir);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content, 'utf-8');
      return JSON.stringify({
        ok: true,
        path: rel,
        bytesWritten: Buffer.byteLength(content, 'utf-8'),
      });
    }

    if (toolName === 'run_sandbox_test') {
      if (!this.allowTestExec) {
        throw new Error('当前沙箱禁止执行测试命令');
      }
      const rel = String(args.testFile ?? '').trim();
      const target = this.resolveSafePath(rel, args.workspaceDir);
      if (!fs.existsSync(target)) {
        throw new Error(`测试文件不存在: ${rel}`);
      }
      const pkgPath = path.join(wsRoot, 'package.json');
      if (!fs.existsSync(pkgPath)) {
        fs.writeFileSync(pkgPath, JSON.stringify({ name: 'sandbox-app', type: 'module' }), 'utf-8');
      }
      try {
        const stdout = execFileSync(process.execPath, ['--test', target], {
          cwd: wsRoot,
          timeout: 20000,
          encoding: 'utf-8',
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        return JSON.stringify({ passed: true, exitCode: 0, output: stdout.slice(0, 3000) });
      } catch (err) {
        const e = err as { status?: number; stdout?: string; stderr?: string; message?: string };
        return JSON.stringify({
          passed: false,
          exitCode: e.status ?? 1,
          output: `${e.stdout ?? ''}\n${e.stderr ?? e.message ?? ''}`.trim().slice(0, 3000),
        });
      }
    }

    if (toolName === 'run_all_sandbox_tests') {
      if (!this.allowTestExec) {
        throw new Error('当前沙箱禁止执行测试命令');
      }
      if (!fs.existsSync(wsRoot)) {
        return JSON.stringify({ passed: false, totalFiles: 0, output: '工作区尚无文件' });
      }
      const pkgPath = path.join(wsRoot, 'package.json');
      if (!fs.existsSync(pkgPath)) {
        fs.writeFileSync(pkgPath, JSON.stringify({ name: 'sandbox-app', type: 'module' }), 'utf-8');
      }
      const testFiles: string[] = [];
      const walkTests = (dir: string): void => {
        if (!fs.existsSync(dir)) {
          return;
        }
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
          if (entry.name.startsWith('.') || entry.name === 'node_modules') {
            continue;
          }
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            walkTests(full);
          } else if (
            entry.name.endsWith('.spec.ts') ||
            entry.name.endsWith('.spec.js') ||
            entry.name.endsWith('.spec.mjs') ||
            entry.name.endsWith('.test.ts') ||
            entry.name.endsWith('.test.js')
          ) {
            testFiles.push(full);
          }
        }
      };
      walkTests(wsRoot);
      if (testFiles.length === 0) {
        return JSON.stringify({
          passed: false,
          totalFiles: 0,
          output: '未发现测试文件（请先编写 tests/*.spec.ts 或 tests/*.spec.mjs 测试）',
        });
      }
      try {
        const stdout = execFileSync(process.execPath, ['--test', ...testFiles.sort()], {
          cwd: wsRoot,
          timeout: 30000,
          encoding: 'utf-8',
          stdio: ['ignore', 'pipe', 'pipe'],
        });
        return JSON.stringify({
          passed: true,
          totalFiles: testFiles.length,
          exitCode: 0,
          output: stdout.slice(-3000),
        });
      } catch (err) {
        const e = err as { status?: number; stdout?: string; stderr?: string; message?: string };
        return JSON.stringify({
          passed: false,
          totalFiles: testFiles.length,
          exitCode: e.status ?? 1,
          output: `${e.stdout ?? ''}\n${e.stderr ?? e.message ?? ''}`.trim().slice(-3000),
        });
      }
    }

    throw new Error(`未知沙箱工具: ${toolName}`);
  }
}
