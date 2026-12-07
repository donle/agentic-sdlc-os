/**
 * @file AgentToolDock.tsx
 * @description 市集里挂在 Agent 卡片下的可运行工具：在线编辑器、原型预览、沙箱测试、需求要点。
 */

import { useState } from 'react';
import { Button, Callout, Text } from '../../kit/index.ts';
import { ArtifactReviewWorkbench } from './ArtifactReviewWorkbench.tsx';
import type { WorkbenchApiClient } from '../WorkbenchApiClient.ts';
import type { MarketplaceToolSurface } from '../types.ts';

export function AgentToolDock({
  apiClient,
  surface,
  runId,
  branchId,
  requirements,
}: {
  apiClient: WorkbenchApiClient;
  surface: MarketplaceToolSurface;
  runId: string | null;
  branchId: string | null;
  requirements: ReadonlyArray<{ id: string; text: string }>;
}) {
  const [log, setLog] = useState<string>('');
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [codeMode, setCodeMode] = useState<'preview' | 'edit'>('preview');

  if (surface === 'project_brief') {
    if (requirements.length === 0) {
      return (
        <Callout tone="neutral" title="还没有打开的项目">
          打开一个项目后，这里会列出那份提案里的核心需求，方便对照验收。
        </Callout>
      );
    }
    return (
      <ul className="mk-brief">
        {requirements.map((item) => (
          <li key={item.id}>
            <strong>{item.id}</strong>
            <span>{item.text}</span>
          </li>
        ))}
      </ul>
    );
  }

  if (!runId || !branchId) {
    return (
      <Callout tone="neutral" title="先打开一个项目">
        这个工具会连到当前项目的沙箱。上面选中一个正在做的项目后，就可以在这里编辑、预览或跑测试。
      </Callout>
    );
  }

  if (surface === 'sandbox_test_runner') {
    return (
      <div className="mk-test-runner">
        <Button
          loading={running}
          onClick={() => {
            setRunning(true);
            setError(null);
            void apiClient
              .triggerLiveSandboxVerification(runId)
              .then((result) => {
                const summary = result.verification;
                setLog(
                  [
                    summary.failedTestCases === 0 ? '测试通过' : '测试未全部通过',
                    `通过 ${summary.passedTestCases} / 失败 ${summary.failedTestCases}`,
                    result.executionLog,
                  ]
                    .filter(Boolean)
                    .join('\n'),
                );
              })
              .catch((err: unknown) => {
                setError(err instanceof Error ? err.message : '跑测试失败');
              })
              .finally(() => setRunning(false));
          }}
        >
          跑这次沙箱测试
        </Button>
        {error ? (
          <Callout tone="warn" title="测试没有跑起来">
            {error}
          </Callout>
        ) : null}
        {log ? <pre className="mk-log">{log}</pre> : <Text variant="sm">还没有本次测试输出。</Text>}
      </div>
    );
  }

  if (surface === 'code_editor') {
    return (
      <div className="mk-code-tool">
        <div className="mk-filters" role="tablist" aria-label="代码工具">
          <button
            type="button"
            className={`mk-filter ${codeMode === 'preview' ? 'is-active' : ''}`}
            onClick={() => setCodeMode('preview')}
          >
            预览代码
          </button>
          <button
            type="button"
            className={`mk-filter ${codeMode === 'edit' ? 'is-active' : ''}`}
            onClick={() => setCodeMode('edit')}
          >
            编辑代码
          </button>
        </div>
        <ArtifactReviewWorkbench
          apiClient={apiClient}
          runId={runId}
          branchId={branchId}
          surface="code_editor"
          mode={codeMode}
        />
      </div>
    );
  }

  return (
    <ArtifactReviewWorkbench
      apiClient={apiClient}
      runId={runId}
      branchId={branchId}
      surface={surface}
    />
  );
}
