/**
 * @file dev.mjs
 * @description 开发时同时监听前端打包和后端进程。
 * 页面、样式一保存就重新打包并让浏览器刷新；服务端 TypeScript 一改就重启进程。
 */

import { spawn } from 'node:child_process';
import * as esbuild from 'esbuild';

const ctx = await esbuild.context({
  entryPoints: ['src/ui/client/main.tsx'],
  bundle: true,
  outfile: 'src/ui/dist/main.js',
  format: 'esm',
  target: 'es2022',
  jsx: 'automatic',
  logLevel: 'info',
});

await ctx.watch();
console.log('[dev] 前端已开始监听，保存 tsx/css 后浏览器会自动刷新');

const child = spawn(process.execPath, ['--watch', 'src/server/WorkbenchServer.ts'], {
  stdio: 'inherit',
  env: { ...process.env, DEV_LIVE_RELOAD: 'true' },
});

const shutdown = async () => {
  child.kill('SIGTERM');
  await ctx.dispose();
  process.exit(0);
};

process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());
child.on('exit', (code) => {
  if (code && code !== 0) {
    process.exit(code);
  }
});
